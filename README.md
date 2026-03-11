# QFC Inference Task Router

Off-chain scheduling daemon that watches the QFC chain for open inference tasks and routes them to available miners.

## Architecture

- **Watcher** — Subscribes to `TaskRegistry` events (TaskSubmitted, TaskCompleted, TaskFailed) via WebSocket
- **Router** — Polls pending queue every 5s, matches tasks to miners by tier, calls `assignTask` on-chain
- **MinerPool** — Polls `MinerRegistry` every 30s, caches miner availability in Redis
- **Challenger** — Injects challenge tasks every 10 assignments, verifies results, tracks reputation
- **Status API** — Express server on port 3290

## API Endpoints

```
GET /health   → { status: "ok", block: N }
GET /stats    → { pending, assigned, completed, failed, miners_online }
GET /queue    → pending task list
GET /miners   → online miners with tier + load
```

## Setup

```bash
cp .env.example .env   # fill in values
npm install
npm run build
npm start
```

## Docker

```bash
docker build -t qfc-inference-router .
docker run --env-file .env -p 3290:3290 qfc-inference-router
```
