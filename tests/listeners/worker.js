/**
 * listeners/worker.js — Real Streaming Load Worker
 * -------------------------------------------------
 * This is what actually stress-tests the Icecast/NGINX stream layer.
 *
 * Each "VU" opens a real HTTP connection to the stream URL and keeps it open,
 * consuming bytes exactly like a mobile or web audio player would.
 * k6 cannot do this — its HTTP client closes connections once headers are read.
 *
 * Environment variables:
 *   STREAM_URL    Full URL to the stream mount  (required)
 *   WORKER_ID     Label for log lines           (default: 0)
 *   CONCURRENCY   Parallel listeners per worker (default: 100)
 *   LISTEN_TIME   Ms each VU listens before reconnecting (default: 300000 = 5m)
 *   RECONNECT     If "1", VUs reconnect after LISTEN_TIME (default: 1)
 *   RAMP_DELAY_MS Ms between each VU start, avoids connection storm (default: 20)
 *
 * Usage (single region):
 *   WORKER_ID=local CONCURRENCY=200 STREAM_URL=https://streams.radioafrique.com/live \
 *     node listeners/worker.js
 *
 * Usage (via geo-run.sh for multi-region simulation):
 *   bash geo-run.sh
 */

"use strict"

const http  = require("http")
const https = require("https")

// ── Config ──────────────────────────────────────────────────────────────────────
const STREAM_URL   = process.env.STREAM_URL
const WORKER_ID    = process.env.WORKER_ID    || "0"
const CONCURRENCY  = parseInt(process.env.CONCURRENCY  || "100", 10)
const LISTEN_TIME  = parseInt(process.env.LISTEN_TIME  || "300000", 10)
const RECONNECT    = process.env.RECONNECT !== "0"   // default true
const RAMP_DELAY   = parseInt(process.env.RAMP_DELAY_MS || "20", 10)

if (!STREAM_URL) {
  console.error("❌  STREAM_URL is required. e.g. https://streams.radioafrique.com/live")
  process.exit(1)
}

// ── Stats ───────────────────────────────────────────────────────────────────────
const stats = {
  active:     0,
  connected:  0,
  errors:     0,
  bytes:      0,
  reconnects: 0,
  startTime:  Date.now(),
}

// Print a live stats line every 10 seconds
setInterval(() => {
  const elapsed   = ((Date.now() - stats.startTime) / 1000).toFixed(0)
  const mbReceived = (stats.bytes / 1024 / 1024).toFixed(1)
  console.log(
    `[${WORKER_ID}] ${elapsed}s | active=${stats.active}` +
    ` connected=${stats.connected} errors=${stats.errors}` +
    ` reconnects=${stats.reconnects} data=${mbReceived}MB`
  )
}, 10_000)

// ── Core listener ───────────────────────────────────────────────────────────────
function listen(id) {
  const transport = STREAM_URL.startsWith("https") ? https : http
  const url       = new URL(STREAM_URL)
  const label     = `[VU-${WORKER_ID}-${id}]`

  const options = {
    hostname: url.hostname,
    port:     url.port || (url.protocol === "https:" ? 443 : 80),
    path:     url.pathname + url.search,
    method:   "GET",
    headers: {
      // Mimic a real browser audio player
      "User-Agent":      "Mozilla/5.0 (compatible; RadioAfrique-LoadTest/2.0)",
      "Accept":          "audio/mpeg, audio/ogg, audio/*, */*",
      "Cache-Control":   "no-cache",
      "Connection":      "keep-alive",
      // Icy protocol — tells Icecast to send stream metadata
      "Icy-MetaData":    "1",
    },
  }

  const startTime = Date.now()
  let bytesThisSession = 0
  let timerFired = false

  const req = transport.request(options, (res) => {
    // A real stream returns 200 and never closes its body
    if (res.statusCode !== 200) {
      console.log(`${label} unexpected status ${res.statusCode}`)
      stats.errors++
      req.destroy()
      scheduleReconnect(id, 5000)
      return
    }

    stats.active++
    stats.connected++

    res.on("data", (chunk) => {
      bytesThisSession      += chunk.length
      stats.bytes           += chunk.length
    })

    res.on("end", () => {
      // Stream server closed the connection (e.g. restart or max-listeners hit)
      stats.active = Math.max(0, stats.active - 1)
      const dur = ((Date.now() - startTime) / 1000).toFixed(1)
      console.log(`${label} server closed  bytes=${bytesThisSession} dur=${dur}s`)
      scheduleReconnect(id, 1000)
    })

    res.on("error", (err) => {
      stats.active  = Math.max(0, stats.active - 1)
      stats.errors++
      console.log(`${label} stream error: ${err.message}`)
      scheduleReconnect(id, 3000)
    })

    // Hold connection open for LISTEN_TIME ms, then drop like a mobile app
    // backgrounding or user changing station
    setTimeout(() => {
      timerFired = true
      stats.active = Math.max(0, stats.active - 1)
      const dur = ((Date.now() - startTime) / 1000).toFixed(1)
      console.log(`${label} session end   bytes=${bytesThisSession} dur=${dur}s`)
      req.destroy()
      scheduleReconnect(id, Math.random() * 5000 + 1000) // 1-6s gap (app behaviour)
    }, LISTEN_TIME)
  })

  req.on("error", (err) => {
    if (timerFired) return   // expected destroy after session end
    stats.errors++
    console.log(`${label} connect error: ${err.message}`)
    scheduleReconnect(id, 5000)
  })

  req.end()
}

function scheduleReconnect(id, delayMs) {
  if (!RECONNECT) return
  stats.reconnects++
  setTimeout(() => listen(id), delayMs)
}

// ── Ramp up ──────────────────────────────────────────────────────────────────────
console.log(
  `\n🎧 Worker [${WORKER_ID}] starting ${CONCURRENCY} listeners` +
  ` (ramp=${RAMP_DELAY}ms/VU  session=${LISTEN_TIME / 1000}s  reconnect=${RECONNECT})`
)
console.log(`   Stream: ${STREAM_URL}\n`)

for (let i = 0; i < CONCURRENCY; i++) {
  setTimeout(() => listen(i), i * RAMP_DELAY)
}

// Graceful shutdown
process.on("SIGINT",  () => { console.log(`\n[${WORKER_ID}] shutting down`); process.exit(0) })
process.on("SIGTERM", () => { console.log(`\n[${WORKER_ID}] shutting down`); process.exit(0) })
