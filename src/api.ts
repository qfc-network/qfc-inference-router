import express, { Request, Response } from "express";
import Redis from "ioredis";
import { ChainClient } from "./chain";
import { MinerPool } from "./minerPool";
import { Stats } from "./types";

const PORT = 3290;

export class StatusApi {
  private app: express.Application;
  private chain: ChainClient;
  private redis: Redis;
  private minerPool: MinerPool;
  private server: ReturnType<typeof this.app.listen> | null = null;

  constructor(chain: ChainClient, redis: Redis, minerPool: MinerPool) {
    this.app = express();
    this.chain = chain;
    this.redis = redis;
    this.minerPool = minerPool;
    this.setupRoutes();
  }

  private setupRoutes(): void {
    this.app.get("/health", async (_req: Request, res: Response) => {
      try {
        const block = await this.chain.getBlockNumber();
        res.json({ status: "ok", block });
      } catch {
        res.status(503).json({ status: "error", block: 0 });
      }
    });

    this.app.get("/stats", async (_req: Request, res: Response) => {
      try {
        const [pending, assigned, completed, failed] = await Promise.all([
          this.redis.get("stats:pending"),
          this.redis.get("stats:assigned"),
          this.redis.get("stats:completed"),
          this.redis.get("stats:failed"),
        ]);

        const miners = await this.minerPool.getAllMiners();
        const minersOnline = miners.filter((m) => m.status !== "offline").length;

        const stats: Stats = {
          pending: parseInt(pending || "0"),
          assigned: parseInt(assigned || "0"),
          completed: parseInt(completed || "0"),
          failed: parseInt(failed || "0"),
          miners_online: minersOnline,
        };

        res.json(stats);
      } catch (err) {
        res.status(500).json({ error: "Failed to fetch stats" });
      }
    });

    this.app.get("/queue", async (_req: Request, res: Response) => {
      try {
        const taskIds = await this.redis.lrange("queue:pending", 0, -1);
        const tasks = [];

        for (const id of taskIds) {
          const data = await this.redis.hgetall(`task:${id}`);
          if (data.id) tasks.push(data);
        }

        res.json(tasks);
      } catch {
        res.status(500).json({ error: "Failed to fetch queue" });
      }
    });

    this.app.get("/miners", async (_req: Request, res: Response) => {
      try {
        const miners = await this.minerPool.getAllMiners();
        res.json(miners);
      } catch {
        res.status(500).json({ error: "Failed to fetch miners" });
      }
    });
  }

  async start(): Promise<void> {
    return new Promise((resolve) => {
      this.server = this.app.listen(PORT, () => {
        console.log(`[api] Status API listening on port ${PORT}`);
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    return new Promise((resolve) => {
      if (this.server) {
        this.server.close(() => resolve());
      } else {
        resolve();
      }
    });
  }
}
