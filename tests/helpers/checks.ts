import { check } from "k6";
import { Response } from "k6/http";

export function assertStatus(res: Response, expected: number, label?: string) {
  return check(res, {
    [`${label ?? "response"} status ${expected}`]: (r) => r.status === expected,
  });
}

export function assertFast(res: Response, maxMs = 500) {
  return check(res, {
    [`response under ${maxMs}ms`]: (r) => r.timings.duration < maxMs,
  });
}

export function assertJsonBody(res: Response) {
  return check(res, {
    "response has JSON body": (r) => {
      try {
        r.json();
        return true;
      } catch {
        return false;
      }
    },
  });
}
