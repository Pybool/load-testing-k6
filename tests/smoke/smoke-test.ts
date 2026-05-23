/**
 * SMOKE TEST
 * ----------
 * Purpose : Verify all endpoints are alive with minimal load.
 * When    : Run before every deployment / CI pipeline.
 * Load    : 1 virtual user, 30 seconds.
 * Pass    : All checks green, 0% error rate.
 * Think time not needed for smoke test
 */


import { sleep, check } from "k6";
import http from "k6/http";
import { Options } from "k6/options";
import { BASE_URL } from "../helpers/config";
import { assertStatus, assertFast, assertJsonBody } from "../helpers/checks";

export const options: Options = {
  vus: 1,
  duration: "30s",
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<1000"],
  },
};

export default function () {
  const health = http.get(`${BASE_URL}/api/health`);
  assertStatus(health, 200, "health");
  assertJsonBody(health);
  assertFast(health, 1000);

  sleep(1);

  const products = http.get(`${BASE_URL}/api/products`);
  assertStatus(products, 200, "products list");
  assertJsonBody(products);

  sleep(1);

  const product = http.get(`${BASE_URL}/api/products/1`);
  assertStatus(product, 200, "single product");

  sleep(1);

  const login = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email: "test@example.com", password: "password123" }),
    { headers: { "Content-Type": "application/json" } }
  );
  assertStatus(login, 200, "login");
  check(login, { "login returns token": (r) => !!(r.json() as { token?: string })?.token });

  sleep(1);

  const notFound = http.get(`${BASE_URL}/api/does-not-exist`);
  assertStatus(notFound, 404, "404 route");

  sleep(1);
}
