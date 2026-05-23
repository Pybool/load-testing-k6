/**
 * STRESS TEST
 * -----------
 * Purpose : Push the system beyond normal load to find the breaking point.
 *           We expect degraded performance or errors — the test documents WHEN
 *           they start, not whether the system survives.
 * When    : After load test passes. Do NOT run in production.
 * Load    : Ramps aggressively to 200 VUs.
 * Pass    : System recovers after peak (error rate drops back below 5%).
 */
import { sleep, group } from "k6";
import http from "k6/http";
import { Options } from "k6/options";
import { Trend } from "k6/metrics";
import { BASE_URL } from "../helpers/config";
import { assertStatus, assertJsonBody } from "../helpers/checks";
import { SummaryData } from "../helpers/types";

const responseTime = new Trend("stress_response_time");

export const options: Options = {
  stages: [
    { duration: "1m",  target: 50  },  // Normal load
    { duration: "2m",  target: 100 },  // Above normal
    { duration: "2m",  target: 150 },  // High load
    { duration: "2m",  target: 200 },  // Breaking point
    { duration: "1m",  target: 100 },  // Scale back
    { duration: "1m",  target: 0   },  // Recovery
  ],
  thresholds: {
    // Stress test: we allow higher error rate — we want to SEE the breaking point
    http_req_failed: ["rate<0.10"],
    http_req_duration: ["p(95)<2000"],
  },
};

export default function () {
  group("Product catalogue under stress", () => {
    const res = http.get(`${BASE_URL}/api/products`);
    responseTime.add(res.timings.duration);
    assertStatus(res, 200, "products under stress");
    assertJsonBody(res);
    sleep(0.5);
  });

  group("Auth under stress", () => {
    const res = http.post(
      `${BASE_URL}/api/auth/login`,
      JSON.stringify({ email: "test@example.com", password: "password123" }),
      { headers: { "Content-Type": "application/json" } }
    );
    assertStatus(res, 200, "login under stress");
    sleep(0.5);
  });

  group("Health check under stress", () => {
    const res = http.get(`${BASE_URL}/api/health`);
    assertStatus(res, 200, "health under stress");
    sleep(0.3);
  });
}

export function handleSummary(data: SummaryData) {
  console.log("=== STRESS TEST SUMMARY ===");
  console.log(`Peak VUs hit:   200`);
  console.log(`Total requests: ${data.metrics.http_reqs?.values?.count}`);
  console.log(`Error rate:     ${((data.metrics.http_req_failed?.values?.rate ?? 0) * 100).toFixed(2)}%`);
  console.log(`p95 duration:   ${data.metrics.http_req_duration?.values?.["p(95)"]?.toFixed(0)}ms`);
  console.log(`p99 duration:   ${data.metrics.http_req_duration?.values?.["p(99)"]?.toFixed(0)}ms`);
}
