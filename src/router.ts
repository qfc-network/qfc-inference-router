import Redis from "ioredis";
import { ChainClient } from "./chain";
import { MinerPool } from "./minerPool";
import { Challenger } from "./challenger";
import { TaskStatus } from "./types";

const POLL_INTERVAL = 5_000;  // 5s
const RETRY_DELAY = 30_000;   // 30s

export class Router {
  private chain: ChainClient;
  private redis: Redis;
  private minerPool: MinerPool;
  private challenger: Challenger;
  private timer: ReturnType<typeof setInterval> | null = null;
  private assignCount = 0;

  constructor(chain: ChainClient, redis: Redis, minerPool: MinerPool, challenger: Challenger) {
    this.chain = chain;
    this.redis = redis;
    this.minerPool = minerPool;
    this.challenger = challenger;
  }

  async start(): Promise<void> {
    this.timer = setInterval(() => this.poll(), POLL_INTERVAL);
    console.log("[router] Polling pending queue every 5s");
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async poll(): Promise<void> {
    try {
      const taskIds = await this.redis.lrange("queue:pending", 0, -1);
      if (taskIds.length === 0) return;

      for (const taskId of taskIds) {
        await this.processTask(taskId);
      }
    } catch (err) {
      console.error("[router] Poll error:", err);
    }
  }

  private async processTask(taskId: string): Promise<void> {
    const taskData = await this.redis.hgetall(`task:${taskId}`);
    if (!taskData.id) return;

    // Check deadline
    const now = Math.floor(Date.now() / 1000);
    if (parseInt(taskData.deadline) < now) {
      console.log(`[router] Task ${taskId} deadline passed, marking failed`);
      await this.redis.lrem("queue:pending", 0, taskId);
      await this.redis.hset(`task:${taskId}`, "status", TaskStatus.Failed);
      await this.redis.decr("stats:pending");
      await this.redis.incr("stats:failed");

      try {
        await this.chain.failTask(taskId, "deadline_passed");
      } catch (err) {
        console.error(`[router] Failed to call failTask on-chain for ${taskId}:`, err);
      }
      return;
    }

    // Check retry delay
    const lastAttempt = await this.redis.get(`task:${taskId}:lastAttempt`);
    if (lastAttempt && Date.now() - parseInt(lastAttempt) < RETRY_DELAY) {
      return; // Too soon to retry
    }

    const minTier = parseInt(taskData.minTier);
    const available = await this.minerPool.getAvailableMiners(minTier);

    if (available.length === 0) {
      console.log(`[router] No miners available for task ${taskId} (minTier=${minTier}), will retry`);
      await this.redis.set(`task:${taskId}:lastAttempt`, Date.now().toString(), "EX", 60);
      return;
    }

    const miner = available[0];

    try {
      console.log(`[router] Assigning task ${taskId} to miner ${miner.address}`);
      const tx = await this.chain.assignTask(taskId, miner.address);
      await tx.wait();

      // Update Redis state
      await this.redis.lrem("queue:pending", 0, taskId);
      await this.redis.lpush("queue:assigned", taskId);
      await this.redis.hset(`task:${taskId}`, {
        status: TaskStatus.Assigned,
        assignedTo: miner.address,
      });
      await this.redis.decr("stats:pending");
      await this.redis.incr("stats:assigned");

      await this.minerPool.markBusy(miner.address);

      this.assignCount++;

      // Inject challenge every 10 tasks
      if (this.assignCount % 10 === 0) {
        await this.challenger.injectChallenge(miner.address);
      }

      console.log(`[router] Task ${taskId} assigned to ${miner.address} (tx: ${tx.hash})`);
    } catch (err) {
      console.error(`[router] Failed to assign task ${taskId}:`, err);
      await this.redis.set(`task:${taskId}:lastAttempt`, Date.now().toString(), "EX", 60);
    }
  }
}
