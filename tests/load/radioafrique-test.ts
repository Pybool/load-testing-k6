import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Rate, Trend, Gauge } from "k6/metrics";

// ── Custom metrics ────────────────────────────────────────────────────────────
const tokenErrors    = new Counter("token_errors");
const streamErrors   = new Counter("stream_errors");
const tokenSuccess   = new Rate("token_success_rate");
const streamSuccess  = new Rate("stream_success_rate");
const tokenDuration  = new Trend("token_duration_ms", true);
const streamHoldMs   = new Trend("stream_hold_ms",    true);
const bytesReceived  = new Counter("stream_bytes_received");

// ── Config ────────────────────────────────────────────────────────────────────
const API_BASE    = "http://51.21.198.90:8000";
const STREAM_BASE = "http://51.21.198.90:7000";
const CHANNEL     = "gbedu";

// How long each VU holds the stream.
// Short = less chance of NAT/router killing the connection from your local PC.
// Raise to 15-20 once confirmed working.
const LISTEN_SECONDS = 20;

// k6 error code for request timeout — for infinite streams this IS success
const ERR_TIMEOUT = 1050;

// ── Load stages ───────────────────────────────────────────────────────────────
export const options = {
  stages: [
  // Warmup
  { duration: "30s", target: 10 },
  { duration: "1m",  target: 50 },
  { duration: "1m",  target: 100 },

  // Early stability
  { duration: "2m",  target: 250 },
  { duration: "2m",  target: 500 },

  // Medium load
  { duration: "3m",  target: 750 },
  { duration: "3m",  target: 1000 },

  // Heavy load
  { duration: "3m",  target: 1500 },
  { duration: "3m",  target: 2000 },

  // Stress region
  { duration: "4m",  target: 3000 },
  { duration: "4m",  target: 4000 },

  // Final push
  { duration: "5m",  target: 5000 },

  // Hold peak
  { duration: "10m", target: 5000 },

  // Cool down
  { duration: "2m",  target: 0 },
],
  thresholds: {
    token_success_rate:  ["rate>0.95"],
    token_duration_ms:   ["p(95)<800", "p(99)<1500"],
    stream_success_rate: ["rate>0.90"],
    stream_hold_ms:      ["p(50)>2000"],  // most streams held > 2s
    http_req_failed:     ["rate<0.10"],
  },
};

// ── Helpers ───────────────────────────────────────────────────────────────────
function buildStreamUrl(rawUrl: string): string {
  // Swap whatever host the API returns with the actual stream base
  try {
    const u = new URL(rawUrl);
    return `${STREAM_BASE}${u.pathname}${u.search}`;
  } catch {
    return rawUrl
      .replace(/https?:\/\/localhost(:\d+)?/,   STREAM_BASE)
      .replace(/https?:\/\/127\.0\.0\.1(:\d+)?/, STREAM_BASE);
  }
}

// Real browser headers — some Icecast auth modules reject non-browser agents
const BROWSER_HEADERS = {
  "User-Agent":      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  "Accept":          "*/*",
  "Accept-Language": "en-US,en;q=0.9",
  "Connection":      "keep-alive",
  "Icy-MetaData":    "1",
  "Origin":          "http://51.21.198.90",
  "Referer":         "http://51.21.198.90/",
};

// ── Main VU logic ─────────────────────────────────────────────────────────────
export default function () {

  // ── Step 1: Get a fresh stream token ──────────────────────────────────────
  const tokenRes = http.get(
    `${API_BASE}/api/v1/stream/token?channel=${CHANNEL}`,
    {
      headers: { Accept: "application/json" },
      timeout: "15s",
      tags:    { name: "token" },
    }
  );

  tokenDuration.add(tokenRes.timings.duration);

  const tokenOk = check(tokenRes, {
    "token → 200":       (r) => r.status === 200,
    "token → has lid":   (r) => {
      try { return !!JSON.parse(r.body as string).lid; }
      catch { return false; }
    },
  });

  tokenSuccess.add(tokenOk);

  if (!tokenOk) {
    tokenErrors.add(1);
    console.error(`[VU ${__VU}] Token failed: status=${tokenRes.status} body=${(tokenRes.body as string)?.slice(0, 120)}`);
    sleep(3);
    return;
  }

  // ── Step 2: Parse token ───────────────────────────────────────────────────
  let streamUrl: string;
  let lid: string;

  try {
    const body = JSON.parse(tokenRes.body as string);
    lid       = body.lid;
    streamUrl = buildStreamUrl(body.streamUrl);
  } catch (e) {
    tokenErrors.add(1);
    console.error(`[VU ${__VU}] Token parse error: ${e}`);
    sleep(3);
    return;
  }

  // Cache-bust to avoid any proxy returning cached responses
  const finalUrl = `${streamUrl}${streamUrl.includes("?") ? "&" : "?"}_t=${Date.now()}&_vu=${__VU}`;

  // ── Step 3: Connect and stream ────────────────────────────────────────────
  //
  // A live Icecast stream NEVER ends — http.get() will always "time out".
  // This is EXPECTED. Success = held connection open for ≥ 50% of LISTEN_SECONDS.
  // Failure = dropped in under 1s (refused/blocked) or got a non-200 status.
  //
  // Using a real browser User-Agent because some Icecast auth modules
  // reject requests that look like bots/scripts.
  //
  const streamRes = http.get(finalUrl, {
    headers:      BROWSER_HEADERS,
    timeout:      `${LISTEN_SECONDS + 5}s`,
    tags:         { name: "stream" },
    responseType: "binary",
  });

  const elapsed        = streamRes.timings.duration;
  const isTimeout      = streamRes.error_code === ERR_TIMEOUT;
  const got200         = streamRes.status === 200;
  const heldLongEnough = elapsed >= (LISTEN_SECONDS * 1000 * 0.5); // ≥ half of target
  const droppedFast    = elapsed < 1000 && !got200;

  // Success conditions:
  //   A) Got a clean 200 (very short LISTEN_SECONDS or fast server close)
  //   B) Timed out after holding ≥ 50% of LISTEN_SECONDS = stream was flowing
  const streamOk = got200 || (isTimeout && heldLongEnough);

  streamHoldMs.add(elapsed);
  streamSuccess.add(streamOk);

  check(streamRes, {
    "stream → connected":       () => streamOk,
    "stream → no instant drop": () => !droppedFast,
  });

  if (streamOk) {
    const bytes = streamRes.body
      ? (streamRes.body as ArrayBuffer).byteLength
      : 0;
    bytesReceived.add(bytes);
    console.log(
      `[VU ${__VU}] ✓ stream — held ${(elapsed / 1000).toFixed(1)}s | ` +
      `${(bytes / 1024).toFixed(0)} KB | lid=${lid}`
    );
  } else {
    streamErrors.add(1);
    console.error(
      `[VU ${__VU}] ✗ stream — status=${streamRes.status} ` +
      `elapsed=${elapsed.toFixed(0)}ms ` +
      `error_code=${streamRes.error_code} ` +
      `url=${finalUrl}`
    );
  }

  // Pause between iterations — prevents the same VU hammering the token
  // endpoint immediately after a stream ends
  sleep(2);
}

// ── Summary ───────────────────────────────────────────────────────────────────
export function handleSummary(data: any) {
  const m = data.metrics;
  const pct = (rate: number | undefined) =>
    rate !== undefined ? (rate * 100).toFixed(1) + "%" : "N/A";
  const ms  = (v: number | undefined) =>
    v !== undefined ? v.toFixed(0) + "ms" : "N/A";
  const mb  = (v: number | undefined) =>
    v !== undefined ? (v / 1024 / 1024).toFixed(2) + " MB" : "N/A";

  const rows: [string, string][] = [
    ["Peak VUs",           String(m.vus_max?.values?.max ?? 0)],
    ["Total HTTP reqs",    String(m.http_reqs?.values?.count ?? 0)],
    ["─────────────────", "────────────────"],
    ["Token success",      pct(m.token_success_rate?.values?.rate)],
    ["Token p50",          ms(m.token_duration_ms?.values?.["p(50)"])],
    ["Token p95",          ms(m.token_duration_ms?.values?.["p(95)"])],
    ["Token p99",          ms(m.token_duration_ms?.values?.["p(99)"])],
    ["─────────────────", "────────────────"],
    ["Stream success",     pct(m.stream_success_rate?.values?.rate)],
    ["Stream hold p50",    ms(m.stream_hold_ms?.values?.["p(50)"])],
    ["Stream hold p95",    ms(m.stream_hold_ms?.values?.["p(95)"])],
    ["Bytes received",     mb(m.stream_bytes_received?.values?.count)],
    ["─────────────────", "────────────────"],
    ["Token errors",       String(m.token_errors?.values?.count ?? 0)],
    ["Stream errors",      String(m.stream_errors?.values?.count ?? 0)],
    ["Overall error rate", pct(m.http_req_failed?.values?.rate)],
  ];

  const lines = [
    "",
    "╔══════════════════════════════════════════════════╗",
    "║      RadioAfrique Load Test — Final Summary      ║",
    `║  Channel: ${CHANNEL.padEnd(38)}║`,
    `║  Run at:  ${new Date().toISOString().slice(0, 19).padEnd(38)}║`,
    "╠══════════════════════════════════════════════════╣",
    ...rows.map(([k, v]) => `║  ${k.padEnd(20)}  ${v.padStart(22)}  ║`),
    "╚══════════════════════════════════════════════════╝",
    "",
  ];

  const output = lines.join("\n");
  console.log(output);

  return {
    stdout:                      output,
    "summary-radioafrique.json": JSON.stringify({
      timestamp:     new Date().toISOString(),
      channel:       CHANNEL,
      peak_vus:      m.vus_max?.values?.max ?? 0,
      token_success: pct(m.token_success_rate?.values?.rate),
      stream_success: pct(m.stream_success_rate?.values?.rate),
      token_p95_ms:  m.token_duration_ms?.values?.["p(95)"] ?? 0,
      stream_hold_p50_ms: m.stream_hold_ms?.values?.["p(50)"] ?? 0,
      stream_hold_p95_ms: m.stream_hold_ms?.values?.["p(95)"] ?? 0,
      bytes_received_mb: (m.stream_bytes_received?.values?.count ?? 0) / 1024 / 1024,
      error_rate:    pct(m.http_req_failed?.values?.rate),
    }, null, 2),
  };
}