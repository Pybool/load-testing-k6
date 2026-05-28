/**
 * listeners/storm.js — Reconnect Storm Simulator
 * ------------------------------------------------
 * Simulates mobile network drops + reconnections.
 *
 * In the real world, listeners drop when:
 *   - Mobile network switches (LTE --→ WiFi)
 *   - App is backgrounded
 *   - Short connectivity interruption
 *   - Stream server sends a 503/restart
 *
 * This script runs CONCURRENCY listeners and randomly kills+restarts
 * each one within DROP_WINDOW_MS.  The result is a rolling reconnect storm
 * that reveals buffering behaviour, max-listener limits, and TCP TIME_WAIT
 * pressure on the NGINX/Icecast layer.
 *
 * Usage:
 *   STREAM_URL=https://streams.radioafrique.com/live \
 *   CONCURRENCY=500 DROP_WINDOW_MS=60000 \
 *     node listeners/storm.js
 */

"use strict"

const http  = require("http")
const https = require("https")

const STREAM_URL    = process.env.STREAM_URL
const WORKER_ID     = process.env.WORKER_ID     || "storm"
const CONCURRENCY   = parseInt(process.env.CONCURRENCY   || "500",   10)
const DROP_WINDOW   = parseInt(process.env.DROP_WINDOW_MS || "60000", 10)  // max ms before forced drop
const MIN_HOLD      = parseInt(process.env.MIN_HOLD_MS    || "5000",  10)  // min listen before drop
const RAMP_DELAY    = parseInt(process.env.RAMP_DELAY_MS  || "30",    10)

if (!STREAM_URL) {
  console.error("❌  STREAM_URL is required")
  process.exit(1)
}

const stats = {
  active: 0, drops: 0, reconnects: 0, errors: 0, bytes: 0, startTime: Date.now(),
}

setInterval(() => {
  const elapsed = ((Date.now() - stats.startTime) / 1000).toFixed(0)
  const mb      = (stats.bytes / 1024 / 1024).toFixed(1)
  console.log(
    `[${WORKER_ID}] ${elapsed}s | active=${stats.active}` +
    ` drops=${stats.drops} reconnects=${stats.reconnects}` +
    ` errors=${stats.errors} data=${mb}MB`
  )
}, 10_000)

function randomDropDelay() {
  // Hold for MIN_HOLD to DROP_WINDOW ms — simulates real session lengths
  return MIN_HOLD + Math.random() * (DROP_WINDOW - MIN_HOLD)
}

function listen(id) {
  const transport = STREAM_URL.startsWith("https") ? https : http
  const url       = new URL(STREAM_URL)
  const label     = `[storm-${id}]`
  let   dropped   = false

  const req = transport.request({
    hostname: url.hostname,
    port:     url.port || (url.protocol === "https:" ? 443 : 80),
    path:     url.pathname + url.search,
    method:   "GET",
    headers: {
      "User-Agent":    "Mozilla/5.0 (compatible; RadioAfrique-StormTest/2.0)",
      "Accept":        "audio/mpeg, audio/ogg, */*",
      "Cache-Control": "no-cache",
      "Icy-MetaData":  "1",
    },
  }, (res) => {
    if (res.statusCode !== 200) {
      stats.errors++
      req.destroy()
      setTimeout(() => listen(id), 3000)
      return
    }

    stats.active++

    res.on("data", (chunk) => { stats.bytes += chunk.length })
    res.on("end",  () => { if (!dropped) { stats.active = Math.max(0, stats.active - 1); reconnect(id, 500) } })
    res.on("error",() => { if (!dropped) { stats.errors++; stats.active = Math.max(0, stats.active - 1); reconnect(id, 2000) } })

    // Random drop — simulates mobile app behaviour
    const holdMs = randomDropDelay()
    setTimeout(() => {
      dropped = true
      stats.active = Math.max(0, stats.active - 1)
      stats.drops++
      req.destroy()
      console.log(`${label} drop after ${(holdMs/1000).toFixed(1)}s`)
      reconnect(id, Math.random() * 3000 + 500);
    }, holdMs)
  })

  req.on("error", (err) => {
    if (dropped) return
    stats.errors++
    reconnect(id, 5000)
  })

  req.end()
}

function reconnect(id, delay) {
  stats.reconnects++
  setTimeout(() => listen(id), delay)
}

console.log(
  `\n Storm [${WORKER_ID}] | ${CONCURRENCY} listeners` +
  ` | drop window ${MIN_HOLD/1000}–${DROP_WINDOW/1000}s\n`
)

for (let i = 0; i < CONCURRENCY; i++) {
  setTimeout(() => listen(i), i * RAMP_DELAY)
}

process.on("SIGINT",  () => { console.log(`\n[${WORKER_ID}] storm ended`); process.exit(0) })
process.on("SIGTERM", () => { console.log(`\n[${WORKER_ID}] storm ended`); process.exit(0) })
