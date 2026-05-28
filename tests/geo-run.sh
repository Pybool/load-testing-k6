#!/usr/bin/env bash
# geo-run.sh — Multi-Region Streaming Load Simulation
# -----------------------------------------------------
# Simulates the real-world geographic split of RadioAfrique listeners across
# Nigeria, Kenya, Ghana, and South Africa — all from a single machine.
#
# Each "region" runs as a separate worker process with its own CONCURRENCY.
# Listener counts are proportional to actual traffic data.
#
# Prerequisites:
#   node >= 18     (check: node -v)
#
# Usage:
#   bash geo-run.sh                         # all 4 regions, default stream
#   STREAM_URL=https://... bash geo-run.sh  # override stream URL
#   SCALE=0.1 bash geo-run.sh               # run at 10% of target (dev mode)
#   MOUNT=/gbedu bash geo-run.sh            # target a specific mount

set -euo pipefail

STREAM_BASE="${STREAM_URL:-https://streams.radioafrique.com}"
MOUNT="${MOUNT:-/live}"
STREAM="${STREAM_BASE}${MOUNT}"
SCALE="${SCALE:-1}"                  # Set SCALE=0.1 for 10% load (dev/CI)
LISTEN_TIME="${LISTEN_TIME:-300000}" # 5 min per session
RAMP_DELAY="${RAMP_DELAY_MS:-20}"

# ── Region targets (full scale) ───────────────────────────────────────────────
#   Nigeria:      1500  (37%)
#   South Africa: 1100  (27%)
#   Kenya:         800  (20%)
#   Ghana:         600  (15%)
#   Total:        4000 concurrent listeners

scale() {
  # bash integer math: multiply then divide
  echo $(( ($1 * 10) / (${SCALE/./} * 10 / 1) ))
}

NG_COUNT=$(python3 -c "print(max(1, int(1500 * ${SCALE})))")
ZA_COUNT=$(python3 -c "print(max(1, int(1100 * ${SCALE})))")
KE_COUNT=$(python3 -c "print(max(1, int(800  * ${SCALE})))")
GH_COUNT=$(python3 -c "print(max(1, int(600  * ${SCALE})))")

echo ""
echo "🌍 RadioAfrique — Geo Load Simulation"
echo "   Stream : ${STREAM}"
echo "   Scale  : ${SCALE}x"
echo ""
echo "   🇳🇬 Nigeria     : ${NG_COUNT} listeners"
echo "   🇿🇦 South Africa: ${ZA_COUNT} listeners"
echo "   🇰🇪 Kenya       : ${KE_COUNT} listeners"
echo "   🇬🇭 Ghana       : ${GH_COUNT} listeners"
echo "   ─────────────────────────────────────────"
TOTAL=$(( NG_COUNT + ZA_COUNT + KE_COUNT + GH_COUNT ))
echo "   Total           : ${TOTAL} concurrent listeners"
echo ""

# ── Launch regions ─────────────────────────────────────────────────────────────
WORKER_ID=ng \
  CONCURRENCY="${NG_COUNT}" \
  STREAM_URL="${STREAM}" \
  LISTEN_TIME="${LISTEN_TIME}" \
  RAMP_DELAY_MS="${RAMP_DELAY}" \
  node listeners/worker.js &
NG_PID=$!
echo "🇳🇬 Nigeria  started (pid ${NG_PID})"

sleep 2   # stagger starts to avoid simultaneous connection storm

WORKER_ID=za \
  CONCURRENCY="${ZA_COUNT}" \
  STREAM_URL="${STREAM}" \
  LISTEN_TIME="${LISTEN_TIME}" \
  RAMP_DELAY_MS="${RAMP_DELAY}" \
  node listeners/worker.js &
ZA_PID=$!
echo "🇿🇦 S.Africa started (pid ${ZA_PID})"

sleep 2

WORKER_ID=ke \
  CONCURRENCY="${KE_COUNT}" \
  STREAM_URL="${STREAM}" \
  LISTEN_TIME="${LISTEN_TIME}" \
  RAMP_DELAY_MS="${RAMP_DELAY}" \
  node listeners/worker.js &
KE_PID=$!
echo "🇰🇪 Kenya   started (pid ${KE_PID})"

sleep 2

WORKER_ID=gh \
  CONCURRENCY="${GH_COUNT}" \
  STREAM_URL="${STREAM}" \
  LISTEN_TIME="${LISTEN_TIME}" \
  RAMP_DELAY_MS="${RAMP_DELAY}" \
  node listeners/worker.js &
GH_PID=$!
echo "🇬🇭 Ghana   started (pid ${GH_PID})"

echo ""
echo "All regions running.  Ctrl+C to stop all."
echo ""
echo "┌──────────────────────────────────────────────────────────────┐"
echo "│  Verify live counts while this runs:                        │"
echo "│  Icecast:  curl http://127.0.0.1:7000/status-json.xsl       │"
echo "│  NGINX:    curl https://streams.radioafrique.com/nginx-status│"
echo "│  Sockets:  ss -tan state established | wc -l                │"
echo "└──────────────────────────────────────────────────────────────┘"

# Trap Ctrl+C and kill all child workers cleanly
cleanup() {
  echo ""
  echo "Stopping all workers..."
  kill "${NG_PID}" "${ZA_PID}" "${KE_PID}" "${GH_PID}" 2>/dev/null || true
  wait
  echo "Done."
}

trap cleanup INT TERM
wait
