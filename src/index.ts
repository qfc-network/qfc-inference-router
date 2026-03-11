import "dotenv/config";
import Redis from "ioredis";
import { loadConfig } from "./types";
import { ChainClient } from "./chain";
import { Watcher } from "./watcher";
import { MinerPool } from "./minerPool";
import { Challenger } from "./challenger";
import { Router } from "./router";
import { StatusApi } from "./api";

async function main(): Promise<void> {
  console.log("QFC Inference Router v0.1 starting...");

  const config = loadConfig();
  const redis = new Redis(config.redisUrl);
  const chain = new ChainClient(config);

  const minerPool = new MinerPool(chain, redis);
  const challenger = new Challenger(chain, redis);
  const watcher = new Watcher(chain, redis);
  const router = new Router(chain, redis, minerPool, challenger);
  const api = new StatusApi(chain, redis, minerPool);

  // Start all components
  await minerPool.start();
  await watcher.start();
  await router.start();
  await api.start();

  console.log("QFC Inference Router running.");

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    console.log(`\n${signal} received, shutting down...`);
    await router.stop();
    await watcher.stop();
    await minerPool.stop();
    await api.stop();
    await chain.destroy();
    redis.disconnect();
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
