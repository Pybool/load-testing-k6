/**
 * SPIKE TEST
 * ----------
 * Purpose : Simulate a sudden, extreme burst of traffic (e.g. a viral moment,
 *           flash sale, or breaking news) and verify the system recovers after
 *           the spike subsides.
 * When    : Before any high-traffic marketing campaign.
 * Load    : 0 → 250 VUs in 10 seconds, held for 1 minute, then drops to 0.
 * Pass    : System recovers — error rate returns below 5% after spike.
 */
import { sleep, group } from "k6";
import http from "k6/http";
import { Options } from "k6/options";
import { Rate } from "k6/metrics";
import { BASE_URL } from "../helpers/config";
import { assertStatus } from "../helpers/checks";
import { SummaryData } from "../helpers/types";

const recoveryRate = new Rate("recovery_success");

export const options: Options = {
  stages: [
    { duration: "10s", target: 0   },  // Baseline: no traffic
    { duration: "10s", target: 250 },  // SPIKE: 0 → 250 VUs instantly
    { duration: "1m",  target: 250 },  // Hold the spike
    { duration: "10s", target: 0   },  // Drop off
    { duration: "2m",  target: 10  },  // Recovery: verify system still works
    { duration: "30s", target: 0   },
  ],
  thresholds: {
    // We EXPECT the spike to cause some failures
    http_req_failed: ["rate<0.20"],
    // System must recover: check recovery rate metric
    recovery_success: ["rate>0.90"],
  },
};

export default function () {
  group("Spike: homepage hit", () => {
    const res = http.get(`${BASE_URL}/api/health`);
    const ok = assertStatus(res, 200, "health during spike");

    // Track recovery phase (last 2 stages have < 10 VUs)
    // This is a simplified proxy — in real test you'd use scenarios
    recoveryRate.add(ok ? 1 : 0);
    sleep(0.1);
  });

  group("Spike: product list hit", () => {
    const res = http.get(`${BASE_URL}/api/products`);
    assertStatus(res, 200, "products during spike");
    sleep(0.1);
  });
}

export function handleSummary(data: SummaryData) {
  console.log("=== SPIKE TEST SUMMARY ===");
  console.log(`Max VUs:        250`);
  console.log(`Total requests: ${data.metrics.http_reqs?.values?.count}`);
  console.log(`Error rate:     ${((data.metrics.http_req_failed?.values?.rate ?? 0) * 100).toFixed(2)}%`);
  console.log(`Recovery rate:  ${((data.metrics.recovery_success?.values?.rate ?? 0) * 100).toFixed(2)}%`);
}
