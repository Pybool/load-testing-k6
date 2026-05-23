import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

// ── Metrics ──────────────────────────────────────────────────────────────────
const streamErrors  = new Counter("stream_errors");
const streamSuccess = new Rate("stream_success_rate");
const streamHoldMs  = new Trend("stream_hold_ms", true);
const bytesReceived = new Counter("stream_bytes_received");

// ── Config ───────────────────────────────────────────────────────────────────
const API_BASE    = "http://51.21.198.90:8000";
const STREAM_BASE = "http://51.21.198.90:7000";
const CHANNEL     = "gbedu";

const LISTEN_SECONDS = 20;
const ERR_TIMEOUT    = 1050;

// ── Load stages ──────────────────────────────────────────────────────────────
export const options = {
  stages: [
    { duration: "30s", target: 10 },
    { duration: "1m",  target: 50 },
    { duration: "1m",  target: 100 },

    { duration: "2m",  target: 250 },
    { duration: "2m",  target: 500 },

    { duration: "3m",  target: 750 },
    { duration: "3m",  target: 1000 },

    { duration: "3m",  target: 1500 },
    { duration: "3m",  target: 2000 },

    { duration: "4m",  target: 3000 },
    { duration: "4m",  target: 4000 },

    { duration: "5m",  target: 5000 },

    { duration: "10m", target: 5000 },

    { duration: "2m",  target: 0 },
  ],
};

// ── Helpers ──────────────────────────────────────────────────────────────────
function buildStreamUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return `${STREAM_BASE}${u.pathname}${u.search}`;
  } catch {
    return rawUrl
      .replace(/https?:\/\/localhost(:\d+)?/, STREAM_BASE)
      .replace(/https?:\/\/127\.0\.0\.1(:\d+)?/, STREAM_BASE);
  }
}

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Accept: "*/*",
  "Accept-Language": "en-US,en;q=0.9",
  Connection: "keep-alive",
  "Icy-MetaData": "1",
  Origin: "http://51.21.198.90",
  Referer: "http://51.21.198.90/",
};

// ── setup() — RUNS ONCE ──────────────────────────────────────────────────────
export function setup() {

  const tokenRes = http.get(
    `${API_BASE}/api/v1/stream/token?channel=${CHANNEL}`,
    {
      headers: { Accept: "application/json" },
      timeout: "15s",
    }
  );

  check(tokenRes, {
    "setup token 200": (r) => r.status === 200,
  });

  const body = JSON.parse(tokenRes.body as string);

  return {
    lid: body.lid,
    streamUrl: buildStreamUrl(body.streamUrl),
  };
}

// ── Main VU logic ────────────────────────────────────────────────────────────
export default function (data: any) {

  const streamUrl = data.streamUrl;
  const lid       = data.lid;

  const finalUrl =
    `${streamUrl}${streamUrl.includes("?") ? "&" : "?"}` +
    `_t=${Date.now()}&_vu=${__VU}`;

  console.log("finalUrl ", finalUrl)

  const streamRes = http.get(finalUrl, {
    headers: BROWSER_HEADERS,
    timeout: `${LISTEN_SECONDS + 5}s`,
    tags: { name: "stream" },
    responseType: "binary",
  });

  const elapsed        = streamRes.timings.duration;
  const isTimeout      = streamRes.error_code === ERR_TIMEOUT;
  const got200         = streamRes.status === 200;
  const heldLongEnough =
    elapsed >= (LISTEN_SECONDS * 1000 * 0.5);

  const streamOk =
    got200 || (isTimeout && heldLongEnough);

  streamHoldMs.add(elapsed);
  streamSuccess.add(streamOk);

  if (streamOk) {

    const bytes = streamRes.body
      ? (streamRes.body as ArrayBuffer).byteLength
      : 0;

    bytesReceived.add(bytes);

    console.log(
      `[VU ${__VU}] ✓ stream held ${(elapsed / 1000).toFixed(1)}s`
    );

  } else {

    streamErrors.add(1);

    console.error(
      `[VU ${__VU}] ✗ stream failed ` +
      `status=${streamRes.status} ` +
      `elapsed=${elapsed.toFixed(0)}ms`
    );
  }

  sleep(2);
}