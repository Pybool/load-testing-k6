#!/usr/bin/env bash
# stream-run.sh — Quick single-region stream load test
# -----------------------------------------------------
# Use this for a fast targeted test against one mount.
# For full geo simulation use: bash geo-run.sh
#
# Usage:
#   bash stream-run.sh                         # 200 VUs on /live
#   CONCURRENCY=500 bash stream-run.sh
#   MOUNT=/gbedu CONCURRENCY=300 bash stream-run.sh
#   STORM=1 bash stream-run.sh                 # reconnect storm mode

set -euo pipefail

STREAM_BASE="${STREAM_URL:-https://streams.radioafrique.com}"
MOUNT="${MOUNT:-/live}"
FULL_URL="${STREAM_BASE}${MOUNT}"
CONCURRENCY="${CONCURRENCY:-200}"
STORM="${STORM:-0}"
LISTEN_TIME="${LISTEN_TIME:-300000}"

echo ""
echo "🎧 Single-region stream test"
echo "   URL         : ${FULL_URL}"
echo "   Concurrency : ${CONCURRENCY}"
echo "   Mode        : $([ "${STORM}" = "1" ] && echo 'STORM (reconnect)' || echo 'steady listeners')"
echo ""

if [ "${STORM}" = "1" ]; then
  WORKER_ID=storm \
    CONCURRENCY="${CONCURRENCY}" \
    STREAM_URL="${FULL_URL}" \
    DROP_WINDOW_MS=60000 \
    node listeners/storm.js
else
  WORKER_ID=local \
    CONCURRENCY="${CONCURRENCY}" \
    STREAM_URL="${FULL_URL}" \
    LISTEN_TIME="${LISTEN_TIME}" \
    node listeners/worker.js
fi
