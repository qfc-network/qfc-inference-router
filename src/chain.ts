import { ethers } from "ethers";
import { Config } from "./types";

const TASK_REGISTRY_ABI = [
  "event TaskSubmitted(uint256 indexed taskId, address indexed requester, string model, uint256 minTier, string input, uint256 deadline, uint256 reward)",
  "event TaskCompleted(uint256 indexed taskId, address indexed miner, string result)",
  "event TaskFailed(uint256 indexed taskId, string reason)",
  "function assignTask(uint256 taskId, address minerAddr) external",
  "function failTask(uint256 taskId, string reason) external",
  "function getTask(uint256 taskId) external view returns (address requester, string model, uint256 minTier, string input, uint256 deadline, uint256 reward, address assignedTo, uint8 status)",
];

const MINER_REGISTRY_ABI = [
  "function getOnlineMiners() external view returns (address[] memory)",
  "function getMinerInfo(address miner) external view returns (uint256 tier, bool online, uint256 lastSeen, uint256 tasksInFlight)",
];

const RESULT_VERIFIER_ABI = [
  "function challengeResult(uint256 taskId, string expectedAnswer) external",
];

export class ChainClient {
  readonly wsProvider: ethers.WebSocketProvider;
  readonly httpProvider: ethers.JsonRpcProvider;
  readonly wallet: ethers.Wallet;
  readonly taskRegistry: ethers.Contract;
  readonly minerRegistry: ethers.Contract;
  readonly resultVerifier: ethers.Contract;

  constructor(config: Config) {
    this.wsProvider = new ethers.WebSocketProvider(config.rpcWs);
    this.httpProvider = new ethers.JsonRpcProvider(config.rpcHttp);
    this.wallet = new ethers.Wallet(config.privateKey, this.httpProvider);

    this.taskRegistry = new ethers.Contract(
      config.taskRegistryAddress,
      TASK_REGISTRY_ABI,
      this.wallet
    );

    this.minerRegistry = new ethers.Contract(
      config.minerRegistryAddress,
      MINER_REGISTRY_ABI,
      this.httpProvider
    );

    this.resultVerifier = new ethers.Contract(
      config.resultVerifierAddress,
      RESULT_VERIFIER_ABI,
      this.wallet
    );

    // Use WS provider for event listening
    this.taskRegistry = new ethers.Contract(
      config.taskRegistryAddress,
      TASK_REGISTRY_ABI,
      this.wallet
    );
  }

  taskRegistryWs(): ethers.Contract {
    return new ethers.Contract(
      this.taskRegistry.target as string,
      TASK_REGISTRY_ABI,
      this.wsProvider
    );
  }

  async getBlockNumber(): Promise<number> {
    return this.httpProvider.getBlockNumber();
  }

  async assignTask(taskId: string, minerAddr: string): Promise<ethers.TransactionResponse> {
    return this.taskRegistry.assignTask(taskId, minerAddr);
  }

  async failTask(taskId: string, reason: string): Promise<ethers.TransactionResponse> {
    return this.taskRegistry.failTask(taskId, reason);
  }

  async getOnlineMiners(): Promise<string[]> {
    return this.minerRegistry.getOnlineMiners();
  }

  async getMinerInfo(
    address: string
  ): Promise<{ tier: number; online: boolean; lastSeen: number; tasksInFlight: number }> {
    const [tier, online, lastSeen, tasksInFlight] = await this.minerRegistry.getMinerInfo(address);
    return {
      tier: Number(tier),
      online,
      lastSeen: Number(lastSeen),
      tasksInFlight: Number(tasksInFlight),
    };
  }

  async challengeResult(taskId: string, expectedAnswer: string): Promise<ethers.TransactionResponse> {
    return this.resultVerifier.challengeResult(taskId, expectedAnswer);
  }

  async destroy(): Promise<void> {
    await this.wsProvider.destroy();
  }
}
