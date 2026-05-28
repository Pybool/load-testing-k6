# RadioAfrique Load Lab v2.0

> Production-grade streaming infrastructure load test suite.

## Why two tools?

| Layer | Tool | Why |
|---|---|---|
| Token API / auth | **k6** | Great for HTTP req/res latency, checks, thresholds |
| Real stream load | **Node.js swarm** | Keeps TCP connections open, flows bytes — like a real listener |
| Geo distribution | **geo-run.sh** | Per-region worker processes with real traffic split |
| Reconnect storms | **storm.js** | Mobile network drop simulation |
| Truth verification | **verify.sh** | Cross-checks Icecast + NGINX + kernel sockets |
| Metrics | **Prometheus + Grafana** | `monitoring/` folder |

**k6 cannot stress-test a streaming URL.** k6's `http.get` completes as soon as
response headers arrive. Even with `timeout` set high and `responseType: "none"`,
k6 does not hold the socket open and consume audio bytes — it just drops the
connection. The `listeners/worker.js` Node swarm does.

---

## Quick start

### 1. Token/API load test (k6)
```bash
npm install
npm run radio          # ramps to 2000 concurrent token fetchers
npm run smoke          # 1 VU, 30s sanity check
npm run stress         # finds API breaking point
```

### 2. Real streaming load (Node.js swarm)

```bash
# Single region — 200 listeners on /live (dev/quick test)
npm run stream

# All 4 geo regions — 4000 total listeners
npm run stream:geo

# Single region, specific mount
MOUNT=/gbedu CONCURRENCY=300 bash stream-run.sh

# Reconnect storm (simulates mobile drops)
npm run stream:storm

# Low-scale dev run (5% of production targets)
npm run stream:dev
```

### 3. Verify listener truth (while load test runs)
```bash
npm run verify
# or poll every 10s:
npm run verify:watch
```

### Manual verification commands

```bash
# Icecast — ground truth for streaming listeners
curl http://127.0.0.1:7000/status-json.xsl

# NGINX stub_status — TCP connection layer
curl https://streams.radioafrique.com/nginx-status

# Kernel — actual established TCP sockets
ss -tan state established | wc -l

# Bandwidth — live throughput
iftop -n   # or: nload
```

---

## Environment variables (.env)

```
BASE_URL=https://radioafrique.com
API_URL=https://api.radioafrique.com
STREAM_URL=https://streams.radioafrique.com
LISTEN_DURATION=300
```

Worker-level overrides (shell only):
```
CONCURRENCY=500      # parallel listeners per worker
LISTEN_TIME=300000   # ms each VU listens before reconnecting (default 5 min)
RAMP_DELAY_MS=20     # ms between each VU start (prevents connection storm)
SCALE=0.1            # geo-run.sh only: run at 10% of production targets
MOUNT=/gbedu         # which stream mount to target
```

---

## Monitoring

```bash
# Start Prometheus
prometheus --config.file=monitoring/prometheus.yml

# Import Grafana dashboard
# Grafana UI → Dashboards → Import → upload monitoring/grafana-dashboard.json
```

Dashboard panels:
- Concurrent listeners per mount (Icecast truth)
- NGINX active connections
- Stream bandwidth (Mbps)
- Listener drop + reconnect rate
- TCP socket count
- Token API p95 latency (from k6)

---

## Architecture

```
┌──────────────────────┐
│   k6 API Suite       │  npm run radio / stress / smoke
│ token, auth, /health │
└─────────┬────────────┘
          │ HTTP req/res
          ▼
┌──────────────────────────────────────────────────────┐
│                  RadioAfrique API                     │
│              api.radioafrique.com                    │
└──────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────┐
│  Node Listener Swarm (listeners/worker.js)                 │  npm run stream:geo
│  NG: 1500  ZA: 1100  KE: 800  GH: 600  = 4000 listeners  │
│  Real TCP sockets, real byte flow, real Icy-MetaData       │
└─────────┬──────────────────────────────────────────────────┘
          │ persistent HTTP/streaming connections
          ▼
┌──────────────────────────┐
│  NGINX + Icecast Layer   │
│  streams.radioafrique.com│
└──────────┬───────────────┘
           │ metrics
           ▼
┌──────────────────────────────────┐
│ Prometheus + Grafana Dashboard   │
│ monitoring/prometheus.yml        │
│ monitoring/grafana-dashboard.json│
└──────────────────────────────────┘

        bash verify.sh ← cross-checks all three truth sources
```
