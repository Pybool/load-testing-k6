# Performance Testing Suite — Project Guide

**Author:** Emmanuel Eko  
**Stack:** Next.js 14 (frontend) · Express 4 + TypeScript (backend) · k6 + TypeScript (tests)

---

## Project Structure

```
performance-testing-suite/
│
├── frontend/                        Next.js 14 app (the UI target)
│   └── app/
│       ├── page.tsx                 Home page
│       ├── dashboard/page.tsx       Dashboard page
│       ├── products/page.tsx        Products list page
│       ├── login/page.tsx           Login page
│       └── api/
│           ├── health/route.ts      GET  /api/health
│           ├── products/route.ts    GET  /api/products
│           └── login/route.ts       POST /api/login
│
├── backend/                         Express API server (the main test target)
│   └── src/
│       ├── index.ts                 App entrypoint — mounts all routes
│       ├── middleware/
│       │   └── logger.ts            Request logger middleware
│       ├── data/
│       │   └── products.ts          In-memory product data (100 items)
│       └── routes/
│           ├── health.ts            GET  /api/health
│           ├── products.ts          GET  /api/products, GET /api/products/:id, POST /api/products
│           ├── auth.ts              POST /api/auth/login, POST /api/auth/register
│           └── users.ts             GET  /api/users, GET /api/users/:id
│
├── tests/                           All k6 tests — TypeScript, compiled by Webpack
│   ├── helpers/
│   │   ├── config.ts                BASE_URL, thresholds — edit this to switch envs
│   │   ├── auth.ts                  login() helper — returns a token from setup()
│   │   ├── checks.ts                assertStatus(), assertFast(), assertJsonBody()
│   │   └── types.ts                 SummaryData and k6 metric types
│   │
│   ├── smoke/
│   │   └── smoke-test.ts            ✅ ALREADY WRITTEN — 1 VU, 30s, all endpoints
│   │
│   ├── load/
│   │   └── load-test.ts             ✅ ALREADY WRITTEN — 0→50 VUs, ~5 min
│   │
│   ├── stress/
│   │   └── stress-test.ts           ✅ ALREADY WRITTEN — 0→200 VUs, breaking point
│   │
│   ├── spike/
│   │   └── spike-test.ts            ✅ ALREADY WRITTEN — 0→250 VUs in 10s
│   │
│   ├── soak/
│   │   └── soak-test.ts             ✅ ALREADY WRITTEN — 30 VUs sustained
│   │
│   ├── reporter.js                  Custom k6 HTML/MD reporter (from your original project)
│   ├── package.json
│   ├── tsconfig.json
│   ├── webpack.config.js
│   └── .babelrc
│
├── reports/
│   ├── html/                        Generated HTML reports land here
│   ├── json/                        Raw JSON summary output
│   └── markdown/                    Markdown summaries for GitHub PRs
│
├── docs/
│   └── testing-plan.md              Full test plan with objectives, thresholds, run commands
│
├── scripts/
│   ├── run-all-tests.sh             Runs smoke → load → stress → spike in sequence
│   └── run-soak.sh                  Runs soak test (pass SOAK_DURATION=30m)
│
├── docker-compose.yml               Spins up frontend + backend together
├── package.json                     Workspace root — delegates to each sub-package
└── PROJECT.md                       This file
```

---

## Quick Start

### 1. Start the servers
```bash
# Option A: directly
cd backend && npm install && npm run dev   # http://localhost:4000
cd frontend && npm install && npm run dev  # http://localhost:3000

# Option B: Docker
docker-compose up --build
```

### 2. Install test dependencies
```bash
cd tests && npm install
```

### 3. Run your first test
```bash
npm run smoke
```

---

## What Tests Are Already Written

All five test files are complete and ready to run:

| File | VUs | Duration | What it tests |
|------|-----|----------|---------------|
| `smoke/smoke-test.ts` | 1 | 30s | All endpoints alive |
| `load/load-test.ts` | 0→50 | ~5min | Normal traffic |
| `stress/stress-test.ts` | 0→200 | ~9min | Breaking point |
| `spike/spike-test.ts` | 0→250 in 10s | ~4min | Traffic burst |
| `soak/soak-test.ts` | 30 sustained | 5min (dev) / 30min (real) | Memory leaks |

---

## What YOU Need to Write

The tests are scaffolded and working. Your task is to **extend and enrich them**
to demonstrate SDET depth on your resume. Here is exactly what to write, in order:

---

### TASK 1 — Add product search to the load test
**File:** `tests/load/load-test.ts`  
**What:** Add a new `group("Search products by category", ...)` block that:
- Hits `GET /api/products?category=electronics`
- Hits `GET /api/products?category=clothing`
- Asserts status 200 and checks the response has a `data` array
- Uses `assertFast(res, 400)` 
- Sleeps 1s between calls

**Why this matters:** Filtering endpoints often have different DB/query characteristics.
Testing them separately gives cleaner performance data per feature.

---

### TASK 2 — Add registration to the smoke test
**File:** `tests/smoke/smoke-test.ts`  
**What:** Add a `group("Registration flow", ...)` block after the login check:
- POST to `/api/auth/register` with a unique email each iteration
  (use `const email = "user_" + Date.now() + "@example.com"`)
- Assert 201 status
- Assert the response body has a `message` field
- Try registering with the same email again — assert 409

**Why this matters:** Registration is a write path. Smoke-testing it confirms
your data validation layer is alive.

---

### TASK 3 — Add a custom Trend metric to the stress test
**File:** `tests/stress/stress-test.ts`  
**What:**
1. Import `Trend` from `k6/metrics`
2. Create `const authTrend = new Trend("auth_response_time")`
3. After each login call in the stress test, add: `authTrend.add(res.timings.duration)`
4. Add a threshold: `auth_response_time: ["p(95)<1500"]`

**Why this matters:** Custom metrics let you isolate one flow's performance
from the overall numbers. Interviewers love this.

---

### TASK 4 — Add pagination scenario to the soak test
**File:** `tests/soak/soak-test.ts`  
**What:** Add a new group that cycles through product pages during the soak:
```typescript
group("Endurance: paginate through products", () => {
  for (let page = 1; page <= 5; page++) {
    const res = http.get(`${BASE_URL}/api/products?page=${page}&limit=10`);
    enduranceTrend.add(res.timings.duration);
    assertStatus(res, 200, `page ${page}`);
    sleep(0.5);
  }
});
```
**Why this matters:** Pagination under load exposes memory not being freed
between requests — a classic soak test finding.

---

### TASK 5 — Write a scenarios-based test (new file)
**File:** `tests/load/scenario-test.ts` (create this file)  
**What:** Use k6's `scenarios` config instead of `stages` to run multiple
user journeys in parallel:

```typescript
export const options: Options = {
  scenarios: {
    browser_users: {
      executor: "ramping-vus",
      stages: [
        { duration: "30s", target: 20 },
        { duration: "2m", target: 20 },
        { duration: "30s", target: 0 },
      ],
      exec: "browseProducts",
    },
    api_users: {
      executor: "constant-arrival-rate",
      rate: 10,           // 10 requests per second
      timeUnit: "1s",
      duration: "3m",
      preAllocatedVUs: 20,
      exec: "callApi",
    },
  },
};

export function browseProducts() { /* products GET flow */ }
export function callApi() { /* auth POST flow */ }
```

**Why this matters:** Scenarios is the modern k6 approach and signals
you know the tool beyond basic tutorials.

---

### TASK 6 — Add HTML report output to all tests
**What:** In the `handleSummary` function of each test, add:
```typescript
import { htmlReport } from "https://raw.githubusercontent.com/benc-uk/k6-reporter/main/dist/bundle.js";

export function handleSummary(data: SummaryData) {
  return {
    "../reports/html/load-report.html": htmlReport(data),
    stdout: textSummary(data, { indent: " ", enableColors: true }),
  };
}
```
(use different filenames per test: `smoke-report.html`, `stress-report.html`, etc.)

**Why this matters:** A hiring manager or client can open the HTML file and
immediately see results — it's a deliverable, not just terminal output.

---

### TASK 7 — Write a README for the tests folder
**File:** `tests/README.md` (create this file)  
**What:** Write a concise README that explains:
1. What performance testing is and why it matters (2-3 sentences)
2. Each test type (smoke, load, stress, spike, soak) in one sentence each
3. How to install and run each test
4. What the thresholds mean
5. How to interpret the HTML report

**Why this matters:** This is what a senior SDET would write for a team.
It's the most resume-visible artifact in the project.

---

## Endpoints Reference

| Method | Path | Body | Returns |
|--------|------|------|---------|
| GET | /api/health | — | `{ status, uptime, timestamp }` |
| GET | /api/products | ?page ?limit ?category | `{ data[], total, page, limit, pages }` |
| GET | /api/products/:id | — | `Product` or 404 |
| POST | /api/products | `{ name, price, category }` | `Product` 201 |
| POST | /api/auth/login | `{ email, password }` | `{ token, user }` or 401 |
| POST | /api/auth/register | `{ email, password }` | `{ message }` 201 or 409 |
| GET | /api/users | — | `{ data[], total }` |
| GET | /api/users/:id | — | `User` or 404 |

---

## Thresholds Explained

```
http_req_failed: rate < 0.01   → Less than 1% of requests can fail
http_req_duration: p(95) < 500 → 95% of all requests complete under 500ms
```

When a threshold fails, k6 exits with code 99. Your CI pipeline can check
this exit code to fail the build.

---

## Resume Talking Points

Once all tasks are complete, you can say:
- "Built a full-stack performance testing suite with Next.js, Express, and k6 in TypeScript"
- "Wrote smoke, load, stress, spike, and soak tests covering 8 API endpoints"
- "Used k6 custom metrics (Trend, Counter, Rate) to measure per-flow performance"
- "Implemented multi-scenario testing with k6's executor API"
- "Generated HTML reports as CI artefacts for stakeholder visibility"
- "Configured pass/fail thresholds enforced in a CI pipeline"
