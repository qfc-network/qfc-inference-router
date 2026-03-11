import Redis from "ioredis";
import { ChainClient } from "./chain";
import { MinerInfo, MinerStatus } from "./types";

const POLL_INTERVAL = 30_000; // 30s

export class MinerPool {
  private chain: ChainClient;
  private redis: Redis;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(chain: ChainClient, redis: Redis) {
    this.chain = chain;
    this.redis = redis;
  }

  async start(): Promise<void> {
    await this.refresh();
    this.timer = setInterval(() => this.refresh(), POLL_INTERVAL);
    console.log("[minerPool] Polling miner registry every 30s");
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async refresh(): Promise<void> {
    try {
      const addresses = await this.chain.getOnlineMiners();
      const existingKeys = await this.redis.keys("miner:*");

      // Mark all existing miners offline first
      for (const key of existingKeys) {
        await this.redis.hset(key, "status", MinerStatus.Offline);
      }

      for (const addr of addresses) {
        const info = await this.chain.getMinerInfo(addr);
        const existing = await this.redis.hgetall(`miner:${addr}`);
        const tasksInFlight = existing.tasksInFlight ? parseInt(existing.tasksInFlight) : info.tasksInFlight;

        const status = tasksInFlight > 0 ? MinerStatus.Busy : MinerStatus.Online;

        await this.redis.hset(`miner:${addr}`, {
          address: addr,
          tier: info.tier.toString(),
          status,
          lastSeen: Date.now().toString(),
          tasksInFlight: tasksInFlight.toString(),
        });
      }

      console.log(`[minerPool] Refreshed: ${addresses.length} miners online`);
    } catch (err) {
      console.error("[minerPool] Refresh error:", err);
    }
  }

  async getAvailableMiners(minTier: number): Promise<MinerInfo[]> {
    const keys = await this.redis.keys("miner:*");
    const miners: MinerInfo[] = [];

    for (const key of keys) {
      const data = await this.redis.hgetall(key);
      if (!data.address) continue;

      const miner: MinerInfo = {
        address: data.address,
        tier: parseInt(data.tier),
        status: data.status as MinerStatus,
        lastSeen: parseInt(data.lastSeen),
        tasksInFlight: parseInt(data.tasksInFlight),
      };

      if (miner.tier >= minTier && miner.status === MinerStatus.Online) {
        miners.push(miner);
      }
    }

    // Sort by least tasks in flight, then highest tier
    return miners.sort((a, b) => a.tasksInFlight - b.tasksInFlight || b.tier - a.tier);
  }

  async getAllMiners(): Promise<MinerInfo[]> {
    const keys = await this.redis.keys("miner:*");
    const miners: MinerInfo[] = [];

    for (const key of keys) {
      const data = await this.redis.hgetall(key);
      if (!data.address) continue;

      miners.push({
        address: data.address,
        tier: parseInt(data.tier),
        status: data.status as MinerStatus,
        lastSeen: parseInt(data.lastSeen),
        tasksInFlight: parseInt(data.tasksInFlight),
      });
    }

    return miners;
  }

  async markBusy(minerAddr: string): Promise<void> {
    await this.redis.hincrby(`miner:${minerAddr}`, "tasksInFlight", 1);
  }
}
