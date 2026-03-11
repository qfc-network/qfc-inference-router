export interface Task {
  id: string;
  requester: string;
  model: string;
  minTier: number;
  input: string;
  deadline: number; // unix timestamp
  reward: bigint;
  submittedAt: number;
  assignedTo?: string;
  status: TaskStatus;
}

export enum TaskStatus {
  Pending = "pending",
  Assigned = "assigned",
  Completed = "completed",
  Failed = "failed",
}

export interface MinerInfo {
  address: string;
  tier: number;
  status: MinerStatus;
  lastSeen: number;
  tasksInFlight: number;
}

export enum MinerStatus {
  Online = "online",
  Busy = "busy",
  Offline = "offline",
}

export interface ChallengeRecord {
  taskId: string;
  minerAddr: string;
  expectedAnswer: string;
  submittedAt: number;
  verified: boolean;
  passed?: boolean;
}

export interface Stats {
  pending: number;
  assigned: number;
  completed: number;
  failed: number;
  miners_online: number;
}

export interface Config {
  rpcWs: string;
  rpcHttp: string;
  privateKey: string;
  redisUrl: string;
  taskRegistryAddress: string;
  minerRegistryAddress: string;
  resultVerifierAddress: string;
}

export function loadConfig(): Config {
  const required = [
    "QFC_RPC_WS",
    "QFC_RPC_HTTP",
    "PRIVATE_KEY",
    "REDIS_URL",
    "TASK_REGISTRY_ADDRESS",
    "MINER_REGISTRY_ADDRESS",
    "RESULT_VERIFIER_ADDRESS",
  ] as const;

  for (const key of required) {
    if (!process.env[key]) {
      throw new Error(`Missing required env var: ${key}`);
    }
  }

  return {
    rpcWs: process.env.QFC_RPC_WS!,
    rpcHttp: process.env.QFC_RPC_HTTP!,
    privateKey: process.env.PRIVATE_KEY!,
    redisUrl: process.env.REDIS_URL!,
    taskRegistryAddress: process.env.TASK_REGISTRY_ADDRESS!,
    minerRegistryAddress: process.env.MINER_REGISTRY_ADDRESS!,
    resultVerifierAddress: process.env.RESULT_VERIFIER_ADDRESS!,
  };
}
