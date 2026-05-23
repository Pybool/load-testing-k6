/**
 * SOAK TEST  (Endurance Test)
 * ---------------------------
 * Purpose : Run normal load for an extended period to expose memory leaks,
 *           connection pool exhaustion, and gradual performance degradation.
 * When    : Weekly in staging. Never on prod.
 * Load    : 30 VUs sustained for 30 minutes (short version for dev: 5 min).
 * Pass    : p95 stays below 500ms throughout — no degradation over time.
 *
 * NOTE: Change SOAK_DURATION env var to "30m" for a real soak test.
 */
import { sleep, group } from "k6";
import http from "k6/http";
import { Options } from "k6/options";
import { Trend } from "k6/metrics";
import { BASE_URL, THRESHOLDS } from "../helpers/config";
import { login, authHeaders } from "../helpers/auth";
import { assertStatus, assertJsonBody } from "../helpers/checks";
import { SummaryData } from "../helpers/types";

// Track response time trend over time to spot gradual degradation
const enduranceTrend = new Trend("endurance_response_time");

const DURATION = __ENV.SOAK_DURATION || "5m"; // Override with SOAK_DURATION=30m

export const options: Options = {
  stages: [
    { duration: "1m",     target: 30 },  // Ramp up
    { duration: DURATION, target: 30 },  // Sustain (change to 30m for real soak)
    { duration: "1m",     target: 0  },  // Ramp down
  ],
  thresholds: {
    ...THRESHOLDS,
    endurance_response_time: ["p(95)<500"],
  },
};

export function setup() {
  return login();
}

export default function (data: { token: string } | null) {
  const token = data?.token ?? "";

  group("Endurance: health", () => {
    const res = http.get(`${BASE_URL}/api/health`);
    enduranceTrend.add(res.timings.duration);
    assertStatus(res, 200, "health");
    sleep(1);
  });

  group("Endurance: product browse", () => {
    const page = Math.ceil(Math.random() * 5);
    const res = http.get(`${BASE_URL}/api/products?page=${page}&limit=10`);
    enduranceTrend.add(res.timings.duration);
    assertStatus(res, 200, "products");
    assertJsonBody(res);
    sleep(2);
  });

  group("Endurance: authenticated call", () => {
    if (!token) return;
    const res = http.get(`${BASE_URL}/api/users`, { headers: authHeaders(token) });
    enduranceTrend.add(res.timings.duration);
    assertStatus(res, 200, "users (auth)");
    sleep(1);
  });
}

export function handleSummary(data: SummaryData) {
  console.log("=== SOAK TEST SUMMARY ===");
  console.log(`Duration:       ${DURATION} sustained`);
  console.log(`Total requests: ${data.metrics.http_reqs?.values?.count}`);
  console.log(`Error rate:     ${((data.metrics.http_req_failed?.values?.rate ?? 0) * 100).toFixed(2)}%`);
  console.log(`p95 duration:   ${data.metrics.http_req_duration?.values?.["p(95)"]?.toFixed(0)}ms`);
  console.log(`p99 duration:   ${data.metrics.http_req_duration?.values?.["p(99)"]?.toFixed(0)}ms`);
  console.log(`Endurance p95:  ${data.metrics.endurance_response_time?.values?.["p(95)"]?.toFixed(0)}ms`);
}
