# Performance Testing Plan
**Author:** Emmanuel Eko  
**Project:** performance-testing-suite  
**Stack:** Next.js 14 · Express 4 · k6 (TypeScript)

---

## 1. Objectives

| Goal | Metric | Target |
|------|--------|--------|
| Normal load handling | p95 response time | < 500ms |
| Error resilience | Error rate under load | < 1% |
| Breaking point | VUs before >10% errors | Document it |
| Recovery after spike | Error rate post-spike | Returns < 5% |
| No memory leaks | p95 over 30min soak | Stays flat |

---

## 2. Environments

| Env | Frontend | Backend | Use |
|-----|----------|---------|-----|
| Local | localhost:3000 | localhost:4000 | Development |
| Staging | staging.example.com | staging-api.example.com | CI/CD + load tests |
| Production | — | — | Smoke only |

Override URLs with env vars:
```bash
k6 run -e BASE_URL=https://staging-api.example.com dist/load/load-test.js
```

---

## 3. Test Types

### 3.1 Smoke Test
- **File:** `tests/smoke/smoke-test.ts`
- **VUs:** 1
- **Duration:** 30s
- **Purpose:** Quick sanity check — are all endpoints alive?
- **Run on:** Every git push, every deployment

### 3.2 Load Test
- **File:** `tests/load/load-test.ts`
- **VUs:** Ramps 0 → 50 → 0
- **Duration:** ~5 minutes total
- **Purpose:** Simulate normal everyday traffic
- **Run on:** Staging before every release

### 3.3 Stress Test
- **File:** `tests/stress/stress-test.ts`
- **VUs:** Ramps 0 → 200 → 0
- **Duration:** ~9 minutes total
- **Purpose:** Find the system breaking point
- **Run on:** Weekly in staging

### 3.4 Spike Test
- **File:** `tests/spike/spike-test.ts`
- **VUs:** 0 → 250 in 10 seconds
- **Duration:** ~4 minutes total
- **Purpose:** Simulate sudden viral/flash-sale traffic burst
- **Run on:** Before major marketing campaigns

### 3.5 Soak Test
- **File:** `tests/soak/soak-test.ts`
- **VUs:** 30 sustained
- **Duration:** 5min (dev) / 30min (real)
- **Purpose:** Detect memory leaks, connection exhaustion
- **Run on:** Weekly, overnight

---

## 4. Thresholds (Pass/Fail)

```
http_req_failed:   rate < 0.01   (< 1% errors)
http_req_duration: p(95) < 500ms
```

Stress and spike tests use relaxed thresholds intentionally — 
we want to measure failure, not prevent the test from running.

---

## 5. Endpoints Under Test

| Method | Endpoint | Test |
|--------|----------|------|
| GET | /api/health | All |
| GET | /api/products | All |
| GET | /api/products/:id | Load, Soak |
| POST | /api/auth/login | Load, Stress, Spike |
| POST | /api/auth/register | Smoke |
| GET | /api/users | Load, Soak |

---

## 6. How to Run

```bash
# Install dependencies
cd tests && npm install

# Smoke test (1 VU, 30s)
npm run smoke

# Load test (up to 50 VUs)
npm run load

# Stress test (up to 200 VUs)
npm run stress

# Spike test (up to 250 VUs, instant)
npm run spike

# Soak test (30 VUs, 5 min default)
npm run soak

# Real 30-minute soak
SOAK_DURATION=30m npm run soak

# All except soak
npm run all
```

---

## 7. Reading Reports

After each test, `reporter.js` generates output in the terminal.  
HTML reports are saved to `reports/html/`.

Key metrics to look at:
- **http_req_duration p95** — are 95% of users getting fast responses?
- **http_req_failed rate** — how many requests errored?
- **iterations** — how many test iterations completed?
- Custom metrics (e.g. `login_duration`) show per-flow performance.
