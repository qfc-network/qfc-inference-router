import Redis from "ioredis";
import { ChainClient } from "./chain";
import { Task, TaskStatus } from "./types";

export class Watcher {
  private chain: ChainClient;
  private redis: Redis;

  constructor(chain: ChainClient, redis: Redis) {
    this.chain = chain;
    this.redis = redis;
  }

  async start(): Promise<void> {
    const registry = this.chain.taskRegistryWs();

    registry.on(
      "TaskSubmitted",
      async (
        taskId: bigint,
        requester: string,
        model: string,
        minTier: bigint,
        input: string,
        deadline: bigint,
        reward: bigint
      ) => {
        const task: Task = {
          id: taskId.toString(),
          requester,
          model,
          minTier: Number(minTier),
          input,
          deadline: Number(deadline),
          reward,
          submittedAt: Date.now(),
          status: TaskStatus.Pending,
        };

        console.log(`[watcher] New task ${task.id} from ${task.requester} (model: ${task.model})`);

        await this.redis.hset(`task:${task.id}`, {
          ...task,
          reward: task.reward.toString(),
          submittedAt: task.submittedAt.toString(),
        });
        await this.redis.lpush("queue:pending", task.id);
        await this.redis.incr("stats:pending");
      }
    );

    registry.on("TaskCompleted", async (taskId: bigint, miner: string) => {
      const id = taskId.toString();
      console.log(`[watcher] Task ${id} completed by ${miner}`);

      await this.redis.hset(`task:${id}`, "status", TaskStatus.Completed);
      await this.redis.lrem("queue:assigned", 0, id);
      await this.redis.decr("stats:assigned");
      await this.redis.incr("stats:completed");

      // Free up the miner
      const current = await this.redis.hget(`miner:${miner}`, "tasksInFlight");
      if (current) {
        await this.redis.hset(`miner:${miner}`, "tasksInFlight", Math.max(0, parseInt(current) - 1).toString());
      }
    });

    registry.on("TaskFailed", async (taskId: bigint, reason: string) => {
      const id = taskId.toString();
      console.log(`[watcher] Task ${id} failed: ${reason}`);

      const assignedTo = await this.redis.hget(`task:${id}`, "assignedTo");
      await this.redis.hset(`task:${id}`, "status", TaskStatus.Failed);
      await this.redis.lrem("queue:assigned", 0, id);
      await this.redis.lrem("queue:pending", 0, id);
      await this.redis.decr("stats:assigned");
      await this.redis.incr("stats:failed");

      if (assignedTo) {
        const current = await this.redis.hget(`miner:${assignedTo}`, "tasksInFlight");
        if (current) {
          await this.redis.hset(`miner:${assignedTo}`, "tasksInFlight", Math.max(0, parseInt(current) - 1).toString());
        }
      }
    });

    console.log("[watcher] Listening for TaskRegistry events...");
  }

  async stop(): Promise<void> {
    const registry = this.chain.taskRegistryWs();
    await registry.removeAllListeners();
  }
}
