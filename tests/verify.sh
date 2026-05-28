#!/usr/bin/env bash
# verify.sh — Listener Verification Layer
# ----------------------------------------
# Cross-checks listener truth across all infrastructure layers.
# Run this WHILE a load test is in progress to verify numbers are real.
#
# Usage:
#   bash verify.sh                  # one-shot
#   watch -n 10 bash verify.sh      # poll every 10s

set -euo pipefail

ICECAST_HOST="${ICECAST_HOST:-http://127.0.0.1:7000}"
NGINX_STATUS="${NGINX_STATUS:-https://streams.radioafrique.com/nginx-status}"

echo ""
echo "╔══════════════════════════════════════════════════════════════╗"
echo "║  RadioAfrique — Listener Verification                        ║"
echo "╠══════════════════════════════════════════════════════════════╣"

# ── 1. Icecast: the ground truth for actual streaming listeners ───────────────
echo "║  [1] Icecast listener count                                  ║"
if ICECAST_DATA=$(curl -sf "${ICECAST_HOST}/status-json.xsl" 2>/dev/null); then
  ICECAST_TOTAL=$(echo "$ICECAST_DATA" | python3 -c "
import sys, json
d = json.load(sys.stdin)
sources = d.get('icestats', {}).get('source', [])
if isinstance(sources, dict): sources = [sources]
total = sum(int(s.get('listeners', 0)) for s in sources)
print(total)
" 2>/dev/null || echo "parse-error")
  echo "║    Icecast listeners : ${ICECAST_TOTAL}$(printf '%*s' $((36 - ${#ICECAST_TOTAL})) '')║"
else
  echo "║    Icecast           : UNREACHABLE (check host/port)         ║"
fi

# ── 2. NGINX stub_status ──────────────────────────────────────────────────────
echo "║  [2] NGINX active connections                                ║"
if NGINX_DATA=$(curl -sf "${NGINX_STATUS}" 2>/dev/null); then
  NGINX_ACTIVE=$(echo "$NGINX_DATA" | grep "Active connections" | awk '{print $3}' || echo "?")
  echo "║    NGINX active      : ${NGINX_ACTIVE}$(printf '%*s' $((36 - ${#NGINX_ACTIVE})) '')║"
else
  echo "║    NGINX status      : UNREACHABLE                           ║"
fi

# ── 3. OS: TCP established sockets ───────────────────────────────────────────
echo "║  [3] Kernel TCP sockets (ESTABLISHED)                        ║"
if command -v ss &>/dev/null; then
  TCP_ESTABLISHED=$(ss -tan state established 2>/dev/null | wc -l)
  # Subtract 1 for the header line
  TCP_ESTABLISHED=$(( TCP_ESTABLISHED - 1 ))
  echo "║    TCP established   : ${TCP_ESTABLISHED}$(printf '%*s' $((36 - ${#TCP_ESTABLISHED})) '')║"
else
  echo "║    ss not available                                          ║"
fi

# ── 4. Bandwidth via /proc/net/dev ───────────────────────────────────────────
echo "║  [4] Network interface bandwidth                              ║"
if [ -f /proc/net/dev ]; then
  IFACE=$(ip route | grep default | awk '{print $5}' | head -1)
  if [ -n "$IFACE" ]; then
    TX1=$(grep "${IFACE}" /proc/net/dev | awk '{print $10}')
    sleep 2
    TX2=$(grep "${IFACE}" /proc/net/dev | awk '{print $10}')
    TX_MBPS=$(python3 -c "print(round(($TX2 - $TX1) * 8 / 2 / 1e6, 2))")
    echo "║    TX bandwidth      : ${TX_MBPS} Mbps$(printf '%*s' $((30 - ${#TX_MBPS})) '')║"
  fi
fi

echo "╚══════════════════════════════════════════════════════════════╝"
echo ""
echo "💡 Tip: all 3 listener counts should be close to each other."
echo "   If NGINX >> Icecast, you have connections that aren't streaming."
echo "   If k6 VUs >> Icecast, k6 is not generating real listener load."
echo ""
