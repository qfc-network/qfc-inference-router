import Redis from "ioredis";
import { ChainClient } from "./chain";
import { ChallengeRecord } from "./types";
import { randomBytes } from "crypto";

export class Challenger {
  private chain: ChainClient;
  private redis: Redis;

  constructor(chain: ChainClient, redis: Redis) {
    this.chain = chain;
    this.redis = redis;
  }

  async injectChallenge(minerAddr: string): Promise<void> {
    const challengeId = `challenge-${randomBytes(8).toString("hex")}`;
    const expectedAnswer = this.generateExpectedAnswer();

    const record: ChallengeRecord = {
      taskId: challengeId,
      minerAddr,
      expectedAnswer,
      submittedAt: Date.now(),
      verified: false,
    };

    await this.redis.hset(`challenge:${challengeId}`, {
      ...record,
      submittedAt: record.submittedAt.toString(),
      verified: "false",
    });

    await this.redis.lpush("queue:challenges", challengeId);

    console.log(`[challenger] Injected challenge ${challengeId} for miner ${minerAddr}`);
  }

  async verifyChallenge(taskId: string, result: string): Promise<boolean> {
    const data = await this.redis.hgetall(`challenge:${taskId}`);
    if (!data.expectedAnswer) return true; // Not a challenge task

    const passed = result === data.expectedAnswer;

    await this.redis.hset(`challenge:${taskId}`, {
      verified: "true",
      passed: passed.toString(),
    });

    if (!passed) {
      console.log(`[challenger] Miner ${data.minerAddr} FAILED challenge ${taskId}`);
      await this.updateReputation(data.minerAddr, -10);

      try {
        const tx = await this.chain.challengeResult(taskId, data.expectedAnswer);
        await tx.wait();
        console.log(`[challenger] Challenge submitted on-chain for ${taskId}`);
      } catch (err) {
        console.error(`[challenger] Failed to submit challenge on-chain:`, err);
      }
    } else {
      console.log(`[challenger] Miner ${data.minerAddr} passed challenge ${taskId}`);
      await this.updateReputation(data.minerAddr, 1);
    }

    return passed;
  }

  private async updateReputation(minerAddr: string, delta: number): Promise<void> {
    const key = `reputation:${minerAddr}`;
    const current = await this.redis.get(key);
    const score = (current ? parseInt(current) : 100) + delta;
    await this.redis.set(key, Math.max(0, Math.min(100, score)).toString());
  }

  private generateExpectedAnswer(): string {
    // Deterministic challenge answer for verification
    return `qfc-verify-${randomBytes(16).toString("hex")}`;
  }
}
