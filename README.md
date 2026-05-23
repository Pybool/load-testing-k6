# Performance Testing Suite

A full-stack performance testing project built with **Next.js 14**, **Express 4**, and **k6 (TypeScript)**.

Built by [Emmanuel Eko](https://qa.emmanueleko.com) to demonstrate SDET-level performance testing skills.

## Stack

| Layer | Tech |
|-------|------|
| Frontend | Next.js 14 (App Router) |
| Backend | Express 4 + TypeScript |
| Tests | k6 + TypeScript + Webpack |
| Reports | Custom HTML reporter |

## Quick Start

```bash
# 1. Start backend (port 4000)
cd backend && npm install && npm run dev

# 2. Start frontend (port 3000)
cd frontend && npm install && npm run dev

# 3. Install test deps
cd tests && npm install

# 4. Run smoke test
npm run smoke
```

## Test Types

| Test | Command | VUs | Duration |
|------|---------|-----|----------|
| Smoke | `npm run smoke` | 1 | 30s |
| Load | `npm run load` | 0→50 | ~5min |
| Stress | `npm run stress` | 0→200 | ~9min |
| Spike | `npm run spike` | 0→250 | ~4min |
| Soak | `npm run soak` | 30 | 5min |

## Read Next

- [`PROJECT.md`](./PROJECT.md) — full folder guide and test-writing tasks
- [`docs/testing-plan.md`](./docs/testing-plan.md) — objectives, thresholds, environments
