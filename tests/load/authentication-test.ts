import { sleep } from "k6";
import http from "k6/http";
import { Counter, Trend } from "k6/metrics";
import { BASE_URL } from "../helpers/config";
import { assertStatus } from "../helpers/checks";
/* @ts-ignore */
import { randomIntBetween } from "https://jslib.k6.io/k6-utils/1.2.0/index.js";
import { authHeaders } from "../helpers/auth";

const loginDuration = new Trend("login_duration");
const failedLogins = new Counter("failed_logins");


export function authentication() {
    const res = http.post(
        `${BASE_URL}/api/auth/login`,
        JSON.stringify({ email: "eko@example.com", password: "eko-password123" }),
        { headers: { "Content-Type": "application/json" } }
    );
    loginDuration.add(res.timings.duration);
    const ok = assertStatus(res, 200, "login");
    if (!ok) failedLogins.add(1);
    sleep(randomIntBetween(1, 2));
}

export function listAuthenticatedUsers(data: { token: string } | null) {
    const token = data?.token ?? "";
    if (!token) return;
    const res = http.get(`${BASE_URL}/api/users`, { headers: authHeaders(token) });
    assertStatus(res, 200, "users list");
    sleep(randomIntBetween(1, 3));
}