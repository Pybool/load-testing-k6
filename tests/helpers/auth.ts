import http from "k6/http";
import { check } from "k6";
import { BASE_URL } from "./config";

export interface AuthToken {
  token: string;
  email: string;
}

/**
 * Logs in and returns a token. Call once in setup(), share via test data.
 */
export function login(email = "eko@example.com", password = "eko-password123"): AuthToken | null {
  const res = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email, password }),
    { headers: { "Content-Type": "application/json" } }
  );

  const ok = check(res, { "login 200": (r) => r.status === 200 });
  if (!ok) {
    console.error(`Login failed: ${res.status} ${res.body}`);
    return null;
  }

  const body = res.json() as { token: string };
  return { token: body.token, email };
}

export function authHeaders(token: string) {
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}
