/**
 * RADIOAFRIQUE — k6 API STRESS TEST
 * ----------------------------------
 * Purpose : Load-test the TOKEN + API layer ONLY.
 *           k6 HTTP closes connections after headers are read — it cannot hold
 *           a streaming socket open like a real audio client.  That job belongs
 *           to listeners/worker.js (Node.js swarm).
 *
 * What we test here:
 *   1. Token endpoint latency & correctness
 *   2. /health under concurrent API traffic
 *   3. Auth correctness (token shape)
 *
 * Run:  npm run radio
 */

import http from "k6/http"
import { check, sleep } from "k6"
import { Rate, Trend, Counter } from "k6/metrics"
import { Options } from "k6/options"

// ── Custom metrics ─────────────────────────────────────────────────────────────
const tokenFetchTime   = new Trend("token_fetch_ms",   true)
const tokenErrors      = new Rate("token_error_rate")
const healthErrors     = new Rate("health_error_rate")
const tokensIssued     = new Counter("tokens_issued")

// ── Config ─────────────────────────────────────────────────────────────────────
const API_URL    = __ENV.API_URL    || "https://api.radioafrique.com"
const STREAM_URL = __ENV.STREAM_URL || "https://streams.radioafrique.com"

// Channel distribution — mirrors real-world traffic split
const CHANNELS = [
  { mount: "/live",             weight: 0.35 },
  { mount: "/gbedu",            weight: 0.20 },
  { mount: "/melody",           weight: 0.15 },
  { mount: "/melody-free-ng",   weight: 0.15 },
  { mount: "/gbedu-free-ng",    weight: 0.10 },
  { mount: "/melody-free-intl", weight: 0.05 },
]

function pickChannel(): string {
  const rand = Math.random()
  let cumulative = 0
  for (const ch of CHANNELS) {
    cumulative += ch.weight
    if (rand <= cumulative) return ch.mount
  }
  return "/live"
}

// ── Stage profile ──────────────────────────────────────────────────────────────
export const options: Options = {
  stages: [
    { duration: "2m",  target: 100  },  // warm up
    { duration: "5m",  target: 500  },  // ramp to 500 concurrent API callers
    { duration: "10m", target: 1000 },  // sustain at 1k
    { duration: "5m",  target: 2000 },  // push hard — token endpoint saturation
    { duration: "5m",  target: 2000 },  // hold at peak
    { duration: "3m",  target: 0    },  // ramp down / cooldown
  ],

  thresholds: {
    "token_fetch_ms":     ["p(95)<500"],    // token must be < 500ms for 95% of VUs
    "token_error_rate":   ["rate<0.005"],   // < 0.5% token failures
    "health_error_rate":  ["rate<0.005"],   // < 0.5% health failures
    "http_req_failed":    ["rate<0.01"],
  },

  // Reuse TCP connections — mirrors real client behaviour
  noConnectionReuse: false,

  // Do NOT buffer response bodies — we only care about status + headers
  discardResponseBodies: true,
}

// ── Pre-flight health check ────────────────────────────────────────────────────
export function setup(): void {
  const health = http.get(`${API_URL}/health`, { timeout: "10s" })
  if (health.status !== 200) {
    throw new Error(`API unhealthy before test: HTTP ${health.status}`)
  }
  console.log("✅ Pre-flight health check passed")
}

// ── VU loop ────────────────────────────────────────────────────────────────────
export default function (): void {
  const mount = pickChannel()
  const vuId  = __VU

  // ── 1. Health ping (background — 1 in 10 VUs) ─────────────────────────────
  if (__VU % 10 === 0) {
    const h = http.get(`${API_URL}/health`, {
      timeout: "5s",
      tags: { name: "health_check" },
    })
    const ok = check(h, { "health: 200": (r) => r.status === 200 })
    healthErrors.add(ok ? 0 : 1)
  }

  // ── 2. Token fetch — the MAIN load target ─────────────────────────────────
  const t0 = Date.now()
  const tokenRes = http.get(`${API_URL}/api/v1/streams/token`, {
    headers: {
      "Accept":     "application/json",
      "User-Agent": `RadioAfrique-LoadTest/2.0 VU-${vuId} ${mount}`,
    },
    timeout: "10s",
    tags: { name: "token_fetch", mount },
  })
  tokenFetchTime.add(Date.now() - t0)

  const tokenOk = check(tokenRes, {
    "token: status 200":  (r) => r.status === 200,
    "token: has lid/url": (r) => {
      try {
        const body = r.json() as Record<string, unknown>
        return !!(body.lid || body.url || body.token)
      } catch { return false }
    },
  })

  if (!tokenOk) {
    tokenErrors.add(1)
    sleep(2)
    return
  }

  tokenErrors.add(0)
  tokensIssued.add(1)

  // ── 3. Think time — random gap between token calls ─────────────────────────
  //    This prevents perfectly-synchronised waves and simulates client behaviour.
  sleep(Math.random() * 5 + 2)   // 2–7 s between calls
}

// ── Summary ────────────────────────────────────────────────────────────────────
export function handleSummary(data: any): Record<string, string> {
  const tok   = data.metrics.token_fetch_ms?.values
  const tErr  = data.metrics.token_error_rate?.values
  const hErr  = data.metrics.health_error_rate?.values
  const cnt   = data.metrics.tokens_issued?.values

  const lines = [
    "",
    "╔══════════════════════════════════════════════════════════════╗",
    "║  RadioAfrique — API / Token Load Test Summary                ║",
    "╠══════════════════════════════════════════════════════════════╣",
    `║  Tokens issued       : ${String(cnt?.count ?? 0).padEnd(36)}║`,
    "╠══════════════════════════════════════════════════════════════╣",
    `║  Token fetch p50     : ${String(((tok?.med   ?? 0).toFixed(0)) + "ms").padEnd(36)}║`,
    `║  Token fetch p95     : ${String(((tok?.["p(95)"] ?? 0).toFixed(0)) + "ms").padEnd(36)}║`,
    `║  Token fetch p99     : ${String(((tok?.["p(99)"] ?? 0).toFixed(0)) + "ms").padEnd(36)}║`,
    "╠══════════════════════════════════════════════════════════════╣",
    `║  Token error rate    : ${String(((tErr?.rate ?? 0) * 100).toFixed(2) + "%").padEnd(36)}║`,
    `║  Health error rate   : ${String(((hErr?.rate ?? 0) * 100).toFixed(2) + "%").padEnd(36)}║`,
    "╠══════════════════════════════════════════════════════════════╣",
    "║  NOTE: Real listener load → run listeners/worker.js swarm   ║",
    "║  See: npm run stream:ng / stream:all                        ║",
    "╚══════════════════════════════════════════════════════════════╝",
    "",
  ]

  console.log(lines.join("\n"))
  return { "stdout": lines.join("\n") }
}
