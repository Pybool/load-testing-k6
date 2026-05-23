// Author: Eko Emmanuel
"use strict";

const fs = require("fs");
const path = require("path");
const http = require("http");
const { exec } = require("child_process");

const args = process.argv.slice(2);
const flags = {};
const positional = [];
for (const arg of args) {
  if (arg.startsWith("--")) {
    const eq = arg.indexOf("=");
    if (eq === -1) flags[arg.slice(2)] = true;
    else flags[arg.slice(2, eq)] = arg.slice(eq + 1);
  } else {
    positional.push(arg);
  }
}

const FORMAT = (flags.format ?? "console").toLowerCase();
const OUT_FILE = flags.out ?? null;
const INPUT_FILE = positional[0] ?? null;
const PORT = parseInt(flags.port ?? "3333", 10);
const NO_SERVE = !!flags["no-serve"];
const TEST_TYPE = (flags.type ?? "general").toLowerCase();
const TEST_NAME = flags.name ?? "test";
const DASHBOARD_ONLY = !!flags.dashboard;

const REPORTS_DIR = path.resolve("reports");
const DB_FILE = path.join(REPORTS_DIR, "db.json");
const DASH_FILE = path.join(REPORTS_DIR, "index.html");

const B = {
  p95_excellent: 100,
  p95_good: 250,
  p95_acceptable: 500,
  p95_poor: 1000,
  rps_high: 100,
  rps_medium: 50,
  rps_low: 10,
  spike_p90_p95: 1.5,
  spike_max_p95: 3,
};

const A = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  cyan: "\x1b[36m",
  white: "\x1b[37m",
};
const useAnsi = FORMAT === "console";
const a = (code, text) => (useAnsi ? `${code}${text}${A.reset}` : text);

const HC = {
  grade: (g) =>
    ({
      Excellent: "#22c55e",
      Good: "#22c55e",
      High: "#22c55e",
      Acceptable: "#f59e0b",
      Medium: "#f59e0b",
      Poor: "#ef4444",
      Low: "#ef4444",
      "Very Low": "#ef4444",
      Critical: "#ef4444",
      A: "#22c55e",
      B: "#06b6d4",
      C: "#f59e0b",
      D: "#ef4444",
      F: "#ef4444",
    })[g] ?? "#94a3b8",
  level: (l) =>
    ({ pass: "#22c55e", fail: "#ef4444", warn: "#f59e0b", info: "#06b6d4" })[
      l
    ] ?? "#94a3b8",
  levelBg: (l) =>
    ({
      pass: "rgba(34,197,94,.08)",
      fail: "rgba(239,68,68,.08)",
      warn: "rgba(245,158,11,.08)",
      info: "rgba(6,182,212,.08)",
    })[l] ?? "rgba(148,163,184,.08)",
  levelIcon: (l) =>
    ({ pass: "\u2713", fail: "\u2717", warn: "\u26a0", info: "\u2139" })[l] ??
    "\u00b7",
  type: (t) =>
    ({
      load: "#06b6d4",
      stress: "#f59e0b",
      soak: "#8b5cf6",
      spike: "#ef4444",
      browser: "#22c55e",
      smoke: "#64748b",
      general: "#94a3b8",
    })[t] ?? "#94a3b8",
};

function escHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const fmt = (ms) =>
  ms == null
    ? "\u2014"
    : ms >= 1000
      ? `${(ms / 1000).toFixed(2)}s`
      : `${Math.round(ms)}ms`;
const fmtDateShort = (iso) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

function parseK6Output(raw) {
  const lines = raw.split("\n");
  const r = {
    thresholds: [],
    checks: {
      total: null,
      succeeded: null,
      failed: null,
      succeededPct: null,
      failedPct: null,
      rate: null,
      items: [],
    },
    http: {
      duration: null,
      failedPct: null,
      failedCount: null,
      totalReqs: null,
      reqs: null,
      reqsRate: null,
    },
    execution: {
      iterationDuration: null,
      iterations: null,
      iterationsRate: null,
      vus: null,
      vusMax: null,
    },
    network: {
      dataReceived: null,
      dataSent: null,
      dataReceivedRate: null,
      dataSentRate: null,
    },
    raw,
  };
  const toMs = (v, u) =>
    u === "s" ? v * 1000 : u === "\u00b5s" ? v / 1000 : v;
  const parseDur = (line) => {
    const s = {};
    for (const [k, re] of [
      ["avg", /avg=([\d.]+)(ms|s|\u00b5s)/],
      ["min", /min=([\d.]+)(ms|s|\u00b5s)/],
      ["med", /med=([\d.]+)(ms|s|\u00b5s)/],
      ["max", /max=([\d.]+)(ms|s|\u00b5s)/],
      ["p90", /p\(90\)=([\d.]+)(ms|s|\u00b5s)/],
      ["p95", /p\(95\)=([\d.]+)(ms|s|\u00b5s)/],
    ]) {
      const m = line.match(re);
      if (m) s[k] = toMs(parseFloat(m[1]), m[2]);
    }
    return s;
  };
  const parseSize = (str) => {
    const m = str.match(/([\d.]+)\s*(B|kB|MB|GB)/i);
    if (!m) return { value: null, unit: null, bytes: null };
    const v = parseFloat(m[1]),
      u = m[2];
    return {
      value: v,
      unit: u,
      bytes: /gb/i.test(u)
        ? v * 1e9
        : /mb/i.test(u)
          ? v * 1e6
          : /kb/i.test(u)
            ? v * 1e3
            : v,
    };
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const tm = line.match(/^([\u2713\u2717])\s+'(.+?)'\s+(.+)$/);
    if (tm) {
      r.thresholds.push({
        passed: tm[1] === "\u2713",
        expression: tm[2],
        actual: tm[3],
      });
      continue;
    }
    if (/^checks_total/.test(line)) {
      const m = line.match(/([\d.]+)\s+([\d.]+)\/s/);
      if (m) {
        r.checks.total = parseInt(m[1]);
        r.checks.rate = parseFloat(m[2]);
      }
    }
    if (/^checks_succeeded/.test(line)) {
      const m = line.match(/([\d.]+)%\s+(\d+)\s+out of\s+(\d+)/);
      if (m) {
        r.checks.succeededPct = parseFloat(m[1]);
        r.checks.succeeded = parseInt(m[2]);
        r.checks.total = parseInt(m[3]);
      }
    }
    if (/^checks_failed/.test(line)) {
      const m = line.match(/([\d.]+)%\s+(\d+)\s+out of\s+(\d+)/);
      if (m) {
        r.checks.failedPct = parseFloat(m[1]);
        r.checks.failed = parseInt(m[2]);
      }
    }
    const ci = line.match(/^([\u2713\u2717])\s+(.+?)(?:\s*\u21b3\s*(.+))?$/);
    if (
      ci &&
      !/rate</.test(line) &&
      !/p\(/.test(line) &&
      !/^checks/.test(line)
    ) {
      const nxt = lines[i + 1]?.trim();
      let pct = null,
        pass = null,
        fail = null;
      if (nxt) {
        const pm = nxt.match(
          /([\d.]+)%\s+\u2014\s+\u2713\s+(\d+)\s+\/\s+\u2717\s+(\d+)/,
        );
        if (pm) {
          pct = parseFloat(pm[1]);
          pass = parseInt(pm[2]);
          fail = parseInt(pm[3]);
        }
      }
      r.checks.items.push({
        passed: ci[1] === "\u2713",
        name: ci[2].trim(),
        pct,
        pass,
        fail,
      });
    }
    const as = line.match(
      /\u21b3\s+([\d.]+)%\s+\u2014\s+\u2713\s+(\d+)\s+\/\s+\u2717\s+(\d+)/,
    );
    if (as && r.checks.items.length > 0) {
      const last = r.checks.items[r.checks.items.length - 1];
      if (!last.pct) {
        last.pct = parseFloat(as[1]);
        last.pass = parseInt(as[2]);
        last.fail = parseInt(as[3]);
      }
    }
    if (/^http_req_duration\.+:/.test(line)) r.http.duration = parseDur(line);
    if (/^http_req_failed\.+:/.test(line)) {
      const m = line.match(/([\d.]+)%\s+(\d+)\s+out of\s+(\d+)/);
      if (m) {
        r.http.failedPct = parseFloat(m[1]);
        r.http.failedCount = parseInt(m[2]);
        r.http.totalReqs = parseInt(m[3]);
      }
    }
    if (/^http_reqs\.+:/.test(line)) {
      const m = line.match(/(\d+)\s+([\d.]+)\/s/);
      if (m) {
        r.http.reqs = parseInt(m[1]);
        r.http.reqsRate = parseFloat(m[2]);
      }
    }
    if (/^iteration_duration\.+:/.test(line))
      r.execution.iterationDuration = parseDur(line);
    if (/^iterations\.+:/.test(line)) {
      const m = line.match(/(\d+)\s+([\d.]+)\/s/);
      if (m) {
        r.execution.iterations = parseInt(m[1]);
        r.execution.iterationsRate = parseFloat(m[2]);
      }
    }
    if (/^vus\.+:/.test(line)) {
      const m = line.match(/vus\.+:\s+(\d+)/);
      if (m) r.execution.vus = parseInt(m[1]);
    }
    if (/^vus_max\.+:/.test(line)) {
      const m = line.match(/vus_max\.+:\s+(\d+)/);
      if (m) r.execution.vusMax = parseInt(m[1]);
    }
    if (/^data_received\.+:/.test(line)) {
      const m = line.match(
        /data_received\.+:\s+([\d.]+ \w+)\s+([\d.]+ \w+\/s)/,
      );
      if (m) {
        r.network.dataReceived = parseSize(m[1]);
        r.network.dataReceivedRate = m[2];
      }
    }
    if (/^data_sent\.+:/.test(line)) {
      const m = line.match(/data_sent\.+:\s+([\d.]+ \w+)\s+([\d.]+ \w+\/s)/);
      if (m) {
        r.network.dataSent = parseSize(m[1]);
        r.network.dataSentRate = m[2];
      }
    }
  }
  return r;
}

function analyze(r) {
  const findings = [],
    recommendations = [],
    scores = [];
  const d = r.http.duration;
  if (d?.p95 != null) {
    const s =
      d.p95 <= B.p95_excellent
        ? 100
        : d.p95 <= B.p95_good
          ? 80
          : d.p95 <= B.p95_acceptable
            ? 55
            : d.p95 <= B.p95_poor
              ? 30
              : 10;
    const g =
      d.p95 <= B.p95_excellent
        ? "Excellent"
        : d.p95 <= B.p95_good
          ? "Good"
          : d.p95 <= B.p95_acceptable
            ? "Acceptable"
            : d.p95 <= B.p95_poor
              ? "Poor"
              : "Critical";
    scores.push({ name: "Latency (p95)", score: s, grade: g });
    if (d.p90 && d.p95 / d.p90 > B.spike_p90_p95) {
      findings.push({
        level: "warn",
        msg: `Latency spike between p90 (${fmt(d.p90)}) and p95 (${fmt(d.p95)}) \u2014 ${(d.p95 / d.p90).toFixed(2)}\u00d7 increase. Top 5% of requests are significantly slower.`,
      });
      recommendations.push(
        "Investigate slowest 5% of requests \u2014 possible GC pauses, cold starts, or connection pool exhaustion.",
      );
    }
    if (d.max && d.max / d.p95 > B.spike_max_p95) {
      findings.push({
        level: "warn",
        msg: `Max latency (${fmt(d.max)}) is ${(d.max / d.p95).toFixed(1)}\u00d7 the p95 \u2014 severe outliers present.`,
      });
      recommendations.push(
        "Check for timeout cascades or retry storms. Consider circuit breakers.",
      );
    }
    if (d.avg && d.med && d.avg / d.med > 1.3)
      findings.push({
        level: "info",
        msg: `Mean (${fmt(d.avg)}) is ${(d.avg / d.med).toFixed(2)}\u00d7 the median (${fmt(d.med)}) \u2014 right-skewed distribution, slow outliers pulling average up.`,
      });
    if (d.p95 > B.p95_good)
      recommendations.push(
        "Add caching layers (CDN, Redis) to bring p95 below 250ms. Profile DB queries and N+1 patterns.",
      );
  }
  const err = r.http.failedPct ?? 0;
  scores.push({
    name: "Error Rate",
    score: err === 0 ? 100 : err < 1 ? 80 : err < 5 ? 40 : 0,
    grade:
      err === 0
        ? "Excellent"
        : err < 1
          ? "Good"
          : err < 5
            ? "Poor"
            : "Critical",
  });
  if (err > 0) {
    findings.push({
      level: err < 1 ? "warn" : "fail",
      msg: `${err.toFixed(2)}% of requests failed (${r.http.failedCount ?? "?"} requests).`,
    });
    recommendations.push(
      "Check upstream service health, rate limits, and capacity. Review error logs.",
    );
  }
  const cp = r.checks.succeededPct ?? 100;
  scores.push({
    name: "Check Pass Rate",
    score:
      cp === 100 ? 100 : cp >= 99 ? 85 : cp >= 95 ? 60 : cp >= 90 ? 35 : 10,
    grade:
      cp === 100
        ? "Excellent"
        : cp >= 99
          ? "Good"
          : cp >= 95
            ? "Acceptable"
            : cp >= 90
              ? "Poor"
              : "Critical",
  });
  const rps = r.http.reqsRate;
  if (rps != null) {
    const s =
      rps >= B.rps_high
        ? 100
        : rps >= B.rps_medium
          ? 70
          : rps >= B.rps_low
            ? 45
            : 20;
    const g =
      rps >= B.rps_high
        ? "High"
        : rps >= B.rps_medium
          ? "Medium"
          : rps >= B.rps_low
            ? "Low"
            : "Very Low";
    scores.push({ name: "Throughput", score: s, grade: g });
  }
  for (const t of r.thresholds) {
    if (!t.passed) {
      findings.push({
        level: "fail",
        msg: `Threshold FAILED: '${t.expression}' \u2014 actual: ${t.actual}`,
      });
      recommendations.push(
        `Fix '${t.expression}': ${thresholdAdvice(t.expression)}`,
      );
    } else
      findings.push({
        level: "pass",
        msg: `Threshold passed: '${t.expression}' \u2014 ${t.actual}`,
      });
  }
  for (const ch of r.checks.items)
    if (!ch.passed && ch.fail)
      findings.push({
        level: "fail",
        msg: `Check "${ch.name}" failed ${ch.fail} time(s) \u2014 ${(100 - (ch.pct ?? 100)).toFixed(1)}% failure rate.`,
      });
  if (
    r.execution.vus != null &&
    r.execution.vusMax != null &&
    r.execution.vus === r.execution.vusMax
  ) {
    findings.push({
      level: "warn",
      msg: `All ${r.execution.vusMax} VUs active simultaneously \u2014 results may be VU-limited.`,
    });
    recommendations.push(
      "Use arrival-rate executor to decouple throughput from VU count.",
    );
  }
  if (r.http.reqs && r.execution.iterations) {
    const ratio = r.http.reqs / r.execution.iterations;
    if (ratio > 1.1)
      findings.push({
        level: "info",
        msg: `Each iteration averaged ${ratio.toFixed(1)} HTTP requests \u2014 multi-step test flow detected.`,
      });
  }
  const overall = Math.round(
    scores.reduce((s, x) => s + x.score, 0) / scores.length,
  );
  const overallGrade =
    overall >= 90
      ? "A"
      : overall >= 75
        ? "B"
        : overall >= 55
          ? "C"
          : overall >= 35
            ? "D"
            : "F";
  const verdict = {
    A: "System performs well under load.",
    B: "Good performance \u2014 minor room for improvement.",
    C: "Acceptable \u2014 some optimisation recommended.",
    D: "Degraded under load \u2014 action required.",
    F: "Failing under load \u2014 immediate intervention needed.",
  }[overallGrade];
  return { scores, overall, overallGrade, verdict, findings, recommendations };
}

function thresholdAdvice(expr) {
  if (/p\(95\)/.test(expr))
    return "Optimise slow request paths \u2014 caching, DB indexing, or horizontal scaling.";
  if (/p\(99\)/.test(expr))
    return "Investigate extreme tail latency \u2014 GC pauses, lock contention, or resource exhaustion.";
  if (/rate</.test(expr))
    return "Error rate too high \u2014 check upstream health, capacity limits, and error logs.";
  if (/avg/.test(expr))
    return "Average response time exceeds target \u2014 profile the most common request paths.";
  return "Review metric against SLOs and optimise accordingly.";
}

const gradeColorAnsi = (g) =>
  ({
    Excellent: A.green,
    Good: A.green,
    High: A.green,
    Acceptable: A.yellow,
    Medium: A.yellow,
    Poor: A.red,
    Low: A.red,
    "Very Low": A.red,
    Critical: A.red,
    A: A.green,
    B: A.cyan,
    C: A.yellow,
    D: A.red,
    F: A.red,
  })[g] ?? A.white;
const levelIconAnsi = (l) =>
  ({ pass: "\u2713", fail: "\u2717", warn: "\u26a0", info: "\u2139" })[l] ??
  "\u00b7";
const levelColorAnsi = (l) =>
  ({ pass: A.green, fail: A.red, warn: A.yellow, info: A.cyan })[l] ?? A.white;
const barAnsi = (score, w = 20) =>
  "\u2588".repeat(Math.round((score / 100) * w)) +
  "\u2591".repeat(w - Math.round((score / 100) * w));

function renderConsole(r, analysis) {
  const L = [];
  const ln = (...s) => L.push(s.join(""));
  const div = (ch = "\u2500", n = 72) => ln(a(A.dim, ch.repeat(n)));
  const hd = (t) => ln("\n", a(A.bold + A.blue, `  ${t}`), "\n");
  const d = r.http.duration;
  div("\u2550");
  ln(
    a(A.bold, "  k6 Performance Report"),
    a(A.dim, `   ${new Date().toLocaleString()}`),
  );
  div("\u2550");
  hd("OVERALL SCORE");
  const gc = gradeColorAnsi(analysis.overallGrade);
  ln(
    `  ${a(gc, `Grade ${analysis.overallGrade}`)}  ${a(A.dim, "[")}${a(gc, barAnsi(analysis.overall))}${a(A.dim, "]")}  ${a(gc, analysis.overall + "/100")}`,
  );
  ln();
  for (const s of analysis.scores) {
    const sc = gradeColorAnsi(s.grade);
    ln(
      `  ${s.name.padEnd(22)}${a(A.dim, "[")}${a(sc, barAnsi(s.score, 16))}${a(A.dim, "]")}  ${a(sc, s.grade.padEnd(10))}${a(A.dim, `(${s.score}/100)`)}`,
    );
  }
  hd("THRESHOLDS");
  if (!r.thresholds.length) ln(a(A.dim, "  No thresholds detected."));
  else
    for (const t of r.thresholds)
      ln(
        `  ${a(t.passed ? A.green : A.red, t.passed ? "\u2713 PASS" : "\u2717 FAIL")}  ${t.expression.padEnd(30)}${a(A.dim, "\u2192 ")}${t.actual}`,
      );
  hd("CHECKS");
  const chk = r.checks;
  if (chk.total) {
    ln(
      `  Total:     ${chk.total}${a(A.dim, chk.rate ? `  (${chk.rate.toFixed(2)}/s)` : "")}`,
    );
    ln(
      `  Passed:    ${a(A.green, String(chk.succeeded ?? "\u2014"))}  ${a(A.dim, `(${chk.succeededPct ?? 0}%)`)}`,
    );
    ln(
      `  Failed:    ${a(A.red, String(chk.failed ?? 0))}  ${a(A.dim, `(${chk.failedPct ?? 0}%)`)}`,
    );
    ln();
    for (const ch of chk.items)
      ln(
        `  ${a(ch.passed ? A.green : A.red, ch.passed ? "\u2713" : "\u2717")}  ${ch.name.padEnd(30)}${ch.pct != null ? `${a(A.dim, "\u2192 ")}${ch.pct.toFixed(1)}% pass  ${a(A.dim, `(\u2713 ${ch.pass ?? 0} / \u2717 ${ch.fail ?? 0})`)}` : ""}`,
      );
  }
  hd("HTTP LATENCY");
  if (d) {
    for (const [k, label] of [
      ["avg", "Average"],
      ["min", "Min"],
      ["med", "Median"],
      ["max", "Max"],
      ["p90", "p90"],
      ["p95", "p95 \u2605"],
    ]) {
      const col =
        k === "p95"
          ? d.p95 > B.p95_acceptable
            ? A.red
            : d.p95 > B.p95_good
              ? A.yellow
              : A.white
          : A.white;
      ln(`  ${label.padEnd(12)}  ${a(col, fmt(d[k]).padStart(10))}`);
    }
    ln();
    ln(a(A.dim, "  Latency distribution:"));
    const pts = [
      ["min", A.green],
      ["med", A.green],
      ["p90", A.yellow],
      ["p95", A.red],
      ["max", A.red],
    ];
    const mx = Math.max(...pts.map(([k]) => d[k] ?? 0));
    for (const [k, col] of pts)
      if (d[k])
        ln(
          `  ${a(A.dim, k.padEnd(4))}  ${a(col, "\u2587".repeat(Math.round((d[k] / mx) * 40)))}  ${fmt(d[k])}`,
        );
  }
  hd("HTTP TRAFFIC");
  ln(`  Total Requests:    ${r.http.reqs ?? "\u2014"}`);
  ln(`  Requests/sec:      ${r.http.reqsRate?.toFixed(2) ?? "\u2014"}`);
  ln(
    `  Error Rate:        ${r.http.failedPct === 0 ? a(A.green, "0.00%") : a(A.red, `${r.http.failedPct?.toFixed(2) ?? "?"}%`)}${a(A.dim, `  (${r.http.failedCount ?? 0} failed)`)}`,
  );
  hd("EXECUTION");
  const ex = r.execution;
  if (ex.iterationDuration)
    for (const [k, label] of [
      ["avg", "Avg iter"],
      ["min", "Min iter"],
      ["med", "Median iter"],
      ["p90", "p90 iter"],
      ["p95", "p95 iter"],
    ])
      ln(`  ${label.padEnd(20)}  ${fmt(ex.iterationDuration[k]).padStart(10)}`);
  ln();
  ln(
    `  Iterations:        ${ex.iterations ?? "\u2014"}  ${a(A.dim, `(${ex.iterationsRate?.toFixed(2) ?? "?"} iter/s)`)}`,
  );
  ln(`  VUs (active):      ${ex.vus ?? "\u2014"}`);
  ln(`  VUs (max):         ${ex.vusMax ?? "\u2014"}`);
  if (ex.vus != null && ex.vusMax != null)
    ln(
      `  VU utilisation:    ${a(ex.vus === ex.vusMax ? A.red : A.green, Math.round((ex.vus / ex.vusMax) * 100) + "%")}`,
    );
  hd("NETWORK");
  const net = r.network;
  ln(
    `  Data received:     ${net.dataReceived?.value ?? "\u2014"} ${net.dataReceived?.unit ?? ""}  ${a(A.dim, `@ ${net.dataReceivedRate ?? "?"}`)}`,
  );
  ln(
    `  Data sent:         ${net.dataSent?.value ?? "\u2014"} ${net.dataSent?.unit ?? ""}  ${a(A.dim, `@ ${net.dataSentRate ?? "?"}`)}`,
  );
  if (net.dataReceived?.bytes && net.dataSent?.bytes)
    ln(
      a(
        A.dim,
        `  Download/Upload ratio: ${(net.dataReceived.bytes / net.dataSent.bytes).toFixed(1)}:1`,
      ),
    );
  hd("FINDINGS");
  if (!analysis.findings.length) ln(a(A.green, "  No issues detected."));
  else
    for (const f of analysis.findings)
      ln(
        `  ${a(levelColorAnsi(f.level), levelIconAnsi(f.level))}  ${a(levelColorAnsi(f.level), f.msg)}`,
      );
  if (analysis.recommendations.length) {
    hd("RECOMMENDATIONS");
    analysis.recommendations.forEach((rec, i) =>
      ln(`  ${a(A.cyan, `${i + 1}.`)}  ${rec}`),
    );
  }
  ln();
  div("\u2550");
  ln(
    `${a(A.dim, "  Verdict: ")}${a(gradeColorAnsi(analysis.overallGrade), analysis.verdict)}`,
  );
  div("\u2550");
  ln();
  return L.join("\n");
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}
function loadDb() {
  if (!fs.existsSync(DB_FILE)) return [];
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  } catch {
    return [];
  }
}
function saveDb(db) {
  ensureDir(REPORTS_DIR);
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), "utf8");
}

function extractMetrics(r, analysis) {
  const d = r.http.duration ?? {};
  return {
    p95: d.p95 ?? null,
    p90: d.p90 ?? null,
    avg: d.avg ?? null,
    med: d.med ?? null,
    max: d.max ?? null,
    errorRate: r.http.failedPct ?? 0,
    rps: r.http.reqsRate ?? null,
    iterations: r.execution.iterations ?? null,
    vusMax: r.execution.vusMax ?? null,
    checksPassPct: r.checks.succeededPct ?? null,
    checksFailed: r.checks.failed ?? 0,
    thresholdsPassed: r.thresholds.filter((t) => t.passed).length,
    thresholdsFailed: r.thresholds.filter((t) => !t.passed).length,
  };
}

function buildComparison(prevEntry, currentMetrics, currentScore) {
  if (!prevEntry) return null;
  const delta = (curr, old, higherBetter = false) => {
    if (curr == null || old == null) return null;
    const diff = curr - old,
      pct = old !== 0 ? (diff / Math.abs(old)) * 100 : null;
    return {
      diff,
      pct,
      improved: higherBetter ? diff > 0 : diff < 0,
      curr,
      old,
    };
  };
  return {
    prev: {
      grade: prevEntry.grade,
      score: prevEntry.score,
      timestamp: prevEntry.timestamp,
      name: prevEntry.name,
      type: prevEntry.type,
    },
    deltas: {
      p95: delta(currentMetrics.p95, prevEntry.metrics.p95),
      errorRate: delta(currentMetrics.errorRate, prevEntry.metrics.errorRate),
      rps: delta(currentMetrics.rps, prevEntry.metrics.rps, true),
      checksPassPct: delta(
        currentMetrics.checksPassPct,
        prevEntry.metrics.checksPassPct,
        true,
      ),
      score: delta(currentScore, prevEntry.score, true),
    },
  };
}

function renderHTML(r, analysis, meta = {}) {
  const { comparison, type = "general", name = "test" } = meta;
  const d = r.http.duration ?? {},
    ex = r.execution,
    net = r.network,
    chk = r.checks;

  const scorePill = (g) =>
    `<span style="display:inline-block;padding:2px 10px;border-radius:999px;background:${HC.grade(g)}22;color:${HC.grade(g)};font-size:12px;font-weight:600">${g}</span>`;
  const scoreBar = (score) => {
    const col = score >= 80 ? "#22c55e" : score >= 55 ? "#f59e0b" : "#ef4444";
    return `<div style="display:flex;align-items:center;gap:10px;flex:1"><div style="flex:1;height:6px;background:#1e293b;border-radius:3px;overflow:hidden"><div style="width:${score}%;height:100%;background:${col};border-radius:3px"></div></div><span style="font-size:12px;color:#64748b;min-width:36px">${score}/100</span></div>`;
  };
  const latBar = (val, max) => {
    if (!val || !max) return `<div style="flex:1"></div>`;
    const w = Math.round((val / max) * 100),
      col =
        val > B.p95_acceptable
          ? "#ef4444"
          : val > B.p95_good
            ? "#f59e0b"
            : "#22c55e";
    return `<div style="height:8px;background:#1e293b;border-radius:4px;overflow:hidden;flex:1"><div style="width:${w}%;height:100%;background:${col};border-radius:4px"></div></div>`;
  };
  const statCard = (label, value, sub = "", color = "#f1f5f9") =>
    `<div style="background:#0f172a;border:1px solid #1e293b;border-radius:12px;padding:20px 22px"><div style="font-size:11px;color:#64748b;letter-spacing:.06em;text-transform:uppercase;margin-bottom:8px">${label}</div><div style="font-size:26px;font-weight:700;color:${color};letter-spacing:-.02em;line-height:1">${value}</div>${sub ? `<div style="font-size:12px;color:#475569;margin-top:6px">${sub}</div>` : ""}</div>`;

  const latencyMax = Math.max(
    d.min ?? 0,
    d.med ?? 0,
    d.p90 ?? 0,
    d.p95 ?? 0,
    d.max ?? 0,
  );

  let compHtml = "";
  if (comparison) {
    const { prev, deltas } = comparison;
    const fmtOld = (v, dec) =>
      typeof v?.toFixed === "function" ? v.toFixed(dec) : String(v ?? 0);
    const deltaCard = (label, delta, unit = "", dec = 0) => {
      if (!delta)
        return `<div style="text-align:center"><div style="font-size:11px;color:#475569;margin-bottom:6px">${label}</div><div style="font-size:18px;color:#475569">\u2014</div></div>`;
      const improved = delta.improved;
      const col = improved ? "#22c55e" : "#ef4444";
      const arrow = improved ? "\u2193" : "\u2191";
      const absDiff = Math.abs(delta.diff).toFixed(dec);
      const pctStr =
        delta.pct != null ? ` (${Math.abs(delta.pct).toFixed(1)}%)` : "";
      const oldStr = fmtOld(delta.old ?? 0, dec);
      return `<div style="text-align:center"><div style="font-size:11px;color:#475569;margin-bottom:6px">${label}</div><div style="font-size:20px;font-weight:700;color:${col}">${arrow} ${absDiff}${unit}</div><div style="font-size:11px;color:#475569">${pctStr} \u00b7 was ${oldStr}${unit}</div></div>`;
    };
    compHtml = `<div style="background:#060d1a;border:1px solid #1e293b;border-radius:14px;padding:22px;margin-bottom:20px">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:18px;flex-wrap:wrap;gap:10px">
        <div><div style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#334155;margin-bottom:4px">vs Previous Run</div><div style="font-size:13px;color:#64748b">${escHtml(prev.type)}/${escHtml(prev.name)} \u00b7 ${fmtDateShort(prev.timestamp)}</div></div>
        <div style="display:flex;align-items:center;gap:10px">
          <div style="text-align:center"><div style="font-size:11px;color:#475569">prev</div><div style="font-size:32px;font-weight:800;color:${HC.grade(prev.grade)}">${prev.grade}</div></div>
          <div style="font-size:18px;color:#1e293b">\u2192</div>
          <div style="text-align:center"><div style="font-size:11px;color:#475569">now</div><div style="font-size:32px;font-weight:800;color:${HC.grade(analysis.overallGrade)}">${analysis.overallGrade}</div></div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;border-top:1px solid #1e293b;padding-top:18px">
        ${deltaCard("p95 Latency", deltas.p95, "ms", 0)}
        ${deltaCard("Error Rate", deltas.errorRate, "%", 2)}
        ${deltaCard("Req/sec", deltas.rps, "", 1)}
        ${deltaCard("Check Pass", deltas.checksPassPct, "%", 1)}
      </div>
    </div>`;
  } else {
    compHtml = `<div style="background:#060d1a;border:1px dashed #1e293b;border-radius:14px;padding:14px 20px;margin-bottom:20px;font-size:13px;color:#334155">\u2726 First run for <strong style="color:#64748b">${escHtml(type)}/${escHtml(name)}</strong> \u2014 baseline established. Future runs will show comparison here.</div>`;
  }

  const threshRows = r.thresholds
    .map(
      (t) =>
        `<div style="display:flex;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid #1e293b"><span style="font-size:16px;color:${t.passed ? "#22c55e" : "#ef4444"}">${t.passed ? "\u2713" : "\u2717"}</span><code style="flex:1;font-family:monospace;font-size:12px;color:#94a3b8;background:#0a1628;padding:3px 8px;border-radius:5px">${escHtml(t.expression)}</code><span style="font-size:12px;color:${t.passed ? "#22c55e" : "#ef4444"};font-weight:500">${escHtml(t.actual)}</span>${scorePill(t.passed ? "Good" : "Poor")}</div>`,
    )
    .join("");
  const checkRows = chk.items
    .map(
      (ch) =>
        `<div style="display:flex;align-items:center;gap:12px;padding:11px 0;border-bottom:1px solid #1e293b"><span style="font-size:15px;color:${ch.passed ? "#22c55e" : "#ef4444"}">${ch.passed ? "\u2713" : "\u2717"}</span><span style="flex:1;color:#e2e8f0;font-size:13px">${escHtml(ch.name)}</span>${ch.pct != null ? `<div style="display:flex;align-items:center;gap:7px;width:160px"><div style="flex:1;height:5px;background:#1e293b;border-radius:3px;overflow:hidden"><div style="width:${ch.pct}%;height:100%;background:${ch.pct >= 99 ? "#22c55e" : ch.pct >= 95 ? "#f59e0b" : "#ef4444"};border-radius:3px"></div></div><span style="font-size:11px;color:#64748b;min-width:36px">${ch.pct.toFixed(1)}%</span></div><span style="font-size:11px;color:#475569">\u2713${ch.pass ?? 0}/\u2717${ch.fail ?? 0}</span>` : ""}</div>`,
    )
    .join("");
  const latRows = [
    ["avg", "Average", d.avg],
    ["min", "Minimum", d.min],
    ["med", "Median", d.med],
    ["p90", "p90", d.p90],
    ["p95", "p95 \u2605", d.p95],
    ["max", "Maximum", d.max],
  ]
    .map(
      ([, l, v]) =>
        `<div style="display:flex;align-items:center;gap:14px;padding:11px 0;border-bottom:1px solid #1e293b"><span style="width:76px;font-size:12px;color:#64748b">${l}</span>${latBar(v, latencyMax)}<span style="width:66px;text-align:right;font-size:13px;font-weight:600;color:${l.includes("\u2605") ? (v > B.p95_acceptable ? "#ef4444" : v > B.p95_good ? "#f59e0b" : "#22c55e") : "#e2e8f0"}">${fmt(v)}</span></div>`,
    )
    .join("");
  const findRows = analysis.findings
    .map(
      (f) =>
        `<div style="display:flex;gap:12px;padding:12px 14px;border-radius:9px;background:${HC.levelBg(f.level)};border:1px solid ${HC.level(f.level)}22;margin-bottom:7px"><span style="font-size:14px;color:${HC.level(f.level)};flex-shrink:0">${HC.levelIcon(f.level)}</span><span style="font-size:13px;color:#cbd5e1;line-height:1.6">${escHtml(f.msg)}</span></div>`,
    )
    .join("");
  const recRows = analysis.recommendations
    .map(
      (rec, i) =>
        `<div style="display:flex;gap:14px;padding:14px;border-radius:9px;background:#0f172a;border:1px solid #1e293b;margin-bottom:7px"><span style="width:20px;height:20px;border-radius:50%;background:#0ea5e922;color:#0ea5e9;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0">${i + 1}</span><span style="font-size:13px;color:#94a3b8;line-height:1.6">${escHtml(rec)}</span></div>`,
    )
    .join("");
  const scoreCards = analysis.scores
    .map(
      (s) =>
        `<div style="display:flex;align-items:center;gap:14px;padding:13px 0;border-bottom:1px solid #1e293b"><span style="width:136px;font-size:13px;color:#94a3b8">${s.name}</span>${scoreBar(s.score)}${scorePill(s.grade)}</div>`,
    )
    .join("");
  const vuUtil =
    ex.vus != null && ex.vusMax != null
      ? Math.round((ex.vus / ex.vusMax) * 100)
      : null;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>k6 \u00b7 ${escHtml(name)} \u00b7 ${escHtml(type)}</title>
<style>*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;background:#020817;color:#e2e8f0;min-height:100vh}h2{font-size:11px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:#334155;margin-bottom:18px}.w{max-width:1100px;margin:0 auto;padding:36px 22px}.card{background:#060d1a;border:1px solid #1e293b;border-radius:16px;padding:26px;margin-bottom:18px}@media(max-width:700px){.g4{grid-template-columns:1fr 1fr!important}.g2{grid-template-columns:1fr!important}}</style>
</head><body>
<div style="background:linear-gradient(135deg,#0f172a,#020817);border-bottom:1px solid #1e293b;padding:28px 22px">
  <div style="max-width:1100px;margin:0 auto">
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px">
      <a href="/index.html" style="font-size:12px;color:#334155;text-decoration:none">\u2190 Dashboard</a>
      <span style="color:#1e293b">|</span>
      <span style="font-size:12px;color:${HC.type(type)};font-weight:600;text-transform:uppercase">${escHtml(type)}</span>
      <span style="font-size:12px;color:#1e293b">/</span>
      <span style="font-size:12px;color:#64748b">${escHtml(name)}</span>
    </div>
    <div style="display:flex;align-items:flex-end;justify-content:space-between;flex-wrap:wrap;gap:16px">
      <div><h1 style="font-size:clamp(22px,4vw,36px);font-weight:800;letter-spacing:-.03em;color:#f8fafc;line-height:1">Performance Report</h1><div style="margin-top:7px;font-size:13px;color:#475569">${new Date().toLocaleString()}</div></div>
      <div style="text-align:center"><div style="font-size:60px;font-weight:800;line-height:1;color:${HC.grade(analysis.overallGrade)}">${analysis.overallGrade}</div><div style="font-size:12px;color:#475569">${analysis.overall}/100</div></div>
    </div>
  </div>
</div>
<div class="w">
  ${compHtml}
  <div class="g4" style="display:grid;grid-template-columns:repeat(4,1fr);gap:13px;margin-bottom:18px">
    ${statCard("p95 Latency", fmt(d.p95), "95th percentile", d.p95 != null ? (d.p95 > B.p95_acceptable ? "#ef4444" : d.p95 > B.p95_good ? "#f59e0b" : "#22c55e") : "#94a3b8")}
    ${statCard("Requests/sec", r.http.reqsRate?.toFixed(1) ?? "\u2014", `${r.http.reqs ?? 0} total`)}
    ${statCard("Error Rate", `${r.http.failedPct?.toFixed(2) ?? "0.00"}%`, `${r.http.failedCount ?? 0} failed`, r.http.failedPct === 0 ? "#22c55e" : "#ef4444")}
    ${statCard("Check Pass", `${chk.succeededPct?.toFixed(1) ?? "\u2014"}%`, `${chk.failed ?? 0} failed`, chk.failedPct === 0 ? "#22c55e" : chk.failedPct < 5 ? "#f59e0b" : "#ef4444")}
  </div>
  <div class="card"><h2>Score Breakdown</h2>${scoreCards}</div>
  <div class="g2" style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:18px">
    <div class="card" style="margin-bottom:0"><h2>Thresholds</h2>${r.thresholds.length ? threshRows : '<div style="color:#475569;font-size:13px">No thresholds defined.</div>'}</div>
    <div class="card" style="margin-bottom:0"><h2>Checks</h2>
      <div style="display:flex;gap:18px;margin-bottom:14px"><div><div style="font-size:20px;font-weight:700;color:#22c55e">${chk.succeeded ?? 0}</div><div style="font-size:11px;color:#475569">passed</div></div><div><div style="font-size:20px;font-weight:700;color:#ef4444">${chk.failed ?? 0}</div><div style="font-size:11px;color:#475569">failed</div></div><div><div style="font-size:20px;font-weight:700;color:#94a3b8">${chk.total ?? 0}</div><div style="font-size:11px;color:#475569">total</div></div></div>
      ${chk.items.length ? checkRows : '<div style="color:#475569;font-size:13px">No checks found.</div>'}
    </div>
  </div>
  <div class="card"><h2>HTTP Latency</h2>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px">
      <div>${latRows}</div>
      <div style="display:flex;flex-direction:column;gap:10px">
        <div style="background:#0f172a;border:1px solid #1e293b;border-radius:11px;padding:16px"><div style="font-size:11px;color:#64748b;margin-bottom:4px">Average</div><div style="font-size:28px;font-weight:700;color:#e2e8f0">${fmt(d.avg)}</div></div>
        <div style="background:#0f172a;border:1px solid #1e293b;border-radius:11px;padding:16px"><div style="font-size:11px;color:#64748b;margin-bottom:4px">p90 \u2192 p95 spread</div><div style="font-size:28px;font-weight:700;color:${d.p90 && d.p95 && d.p95 / d.p90 > B.spike_p90_p95 ? "#f59e0b" : "#22c55e"}">${d.p90 && d.p95 ? (d.p95 - d.p90).toFixed(0) + "ms" : "\u2014"}</div></div>
        <div style="background:#0f172a;border:1px solid #1e293b;border-radius:11px;padding:16px"><div style="font-size:11px;color:#64748b;margin-bottom:4px">Max outlier ratio</div><div style="font-size:28px;font-weight:700;color:${d.max && d.p95 && d.max / d.p95 > B.spike_max_p95 ? "#ef4444" : "#22c55e"}">${d.max && d.p95 ? (d.max / d.p95).toFixed(1) + "\u00d7" : "\u2014"}</div></div>
      </div>
    </div>
  </div>
  <div class="g2" style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:18px">
    <div class="card" style="margin-bottom:0"><h2>Execution</h2>
      ${[
        [
          "Iterations",
          ex.iterations ?? "\u2014",
          ex.iterationsRate ? `${ex.iterationsRate.toFixed(2)} iter/s` : "",
        ],
        ["VUs (active)", ex.vus ?? "\u2014", ""],
        [
          "VUs (max)",
          ex.vusMax ?? "\u2014",
          vuUtil != null ? `${vuUtil}% utilisation` : "",
        ],
        ["Avg iter time", fmt(ex.iterationDuration?.avg), ""],
        ["p95 iter time", fmt(ex.iterationDuration?.p95), ""],
      ]
        .map(
          ([l, v, s]) =>
            `<div style="display:flex;justify-content:space-between;align-items:baseline;padding:9px 0;border-bottom:1px solid #1e293b"><span style="font-size:12px;color:#64748b">${l}</span><div style="text-align:right"><span style="font-size:13px;font-weight:600;color:#e2e8f0">${v}</span>${s ? `<div style="font-size:11px;color:#475569">${s}</div>` : ""}</div></div>`,
        )
        .join("")}
    </div>
    <div class="card" style="margin-bottom:0"><h2>Network</h2>
      ${[
        [
          "Data Received",
          `${net.dataReceived?.value ?? "\u2014"} ${net.dataReceived?.unit ?? ""}`,
          net.dataReceivedRate ?? "",
        ],
        [
          "Data Sent",
          `${net.dataSent?.value ?? "\u2014"} ${net.dataSent?.unit ?? ""}`,
          net.dataSentRate ?? "",
        ],
        [
          "Down/Up Ratio",
          net.dataReceived?.bytes && net.dataSent?.bytes
            ? `${(net.dataReceived.bytes / net.dataSent.bytes).toFixed(1)}:1`
            : "\u2014",
          "",
        ],
      ]
        .map(
          ([l, v, s]) =>
            `<div style="display:flex;justify-content:space-between;align-items:baseline;padding:9px 0;border-bottom:1px solid #1e293b"><span style="font-size:12px;color:#64748b">${l}</span><div style="text-align:right"><span style="font-size:13px;font-weight:600;color:#e2e8f0">${v}</span>${s ? `<div style="font-size:11px;color:#475569">${s}</div>` : ""}</div></div>`,
        )
        .join("")}
    </div>
  </div>
  <div class="card"><h2>Findings</h2>${analysis.findings.length ? findRows : '<div style="color:#22c55e;font-size:13px">\u2713 No issues detected.</div>'}</div>
  ${analysis.recommendations.length ? `<div class="card"><h2>Recommendations</h2>${recRows}</div>` : ""}
  <div style="text-align:center;padding:18px 0;color:#1e293b;font-size:11px">k6-report.js \u00b7 ${new Date().toISOString()}</div>
</div></body></html>`;
}

function renderMarkdown(r, analysis) {
  const d = r.http.duration ?? {},
    L = [];
  const ln = (...s) => L.push(s.join(""));
  ln("# k6 Performance Report");
  ln(`> ${new Date().toLocaleString()}`);
  ln();
  ln(`## Overall: ${analysis.overallGrade} (${analysis.overall}/100)`);
  ln(`*${analysis.verdict}*`);
  ln();
  ln("| Dimension | Score | Grade |");
  ln("|---|---:|---|");
  for (const s of analysis.scores)
    ln(`| ${s.name} | ${s.score}/100 | ${s.grade} |`);
  ln();
  ln("## Thresholds");
  for (const t of r.thresholds)
    ln(
      `- ${t.passed ? "\u2705" : "\u274c"} \`${t.expression}\` \u2192 ${t.actual}`,
    );
  ln();
  ln("## Checks");
  ln(`- **Total:** ${r.checks.total ?? "\u2014"}`);
  ln(
    `- **Passed:** ${r.checks.succeeded ?? "\u2014"} (${r.checks.succeededPct ?? 0}%)`,
  );
  ln(`- **Failed:** ${r.checks.failed ?? 0}`);
  for (const ch of r.checks.items)
    ln(
      `- ${ch.passed ? "\u2705" : "\u274c"} **${ch.name}**${ch.pct != null ? ` \u2014 ${ch.pct.toFixed(1)}% pass` : ""}`,
    );
  ln();
  ln("## HTTP Latency");
  ln("| Metric | Value |");
  ln("|---|---:|");
  for (const [k, l] of [
    ["avg", "Average"],
    ["min", "Min"],
    ["med", "Median"],
    ["p90", "p90"],
    ["p95", "**p95 \u2605**"],
    ["max", "Max"],
  ])
    ln(`| ${l} | ${fmt(d[k])} |`);
  ln();
  ln("## HTTP Traffic");
  ln(`- **Requests/sec:** ${r.http.reqsRate?.toFixed(2) ?? "\u2014"}`);
  ln(`- **Total:** ${r.http.reqs ?? "\u2014"}`);
  ln(`- **Error Rate:** ${r.http.failedPct?.toFixed(2) ?? 0}%`);
  ln();
  ln("## Execution");
  ln(`- **Iterations:** ${r.execution.iterations ?? "\u2014"}`);
  ln(
    `- **VUs:** ${r.execution.vus ?? "\u2014"} / ${r.execution.vusMax ?? "\u2014"} max`,
  );
  ln();
  ln("## Findings");
  for (const f of analysis.findings)
    ln(
      `- ${{ pass: "\u2705", fail: "\u274c", warn: "\u26a0\ufe0f", info: "\u2139\ufe0f" }[f.level] ?? "\u2022"} ${f.msg}`,
    );
  if (analysis.recommendations.length) {
    ln();
    ln("## Recommendations");
    analysis.recommendations.forEach((rec, i) => ln(`${i + 1}. ${rec}`));
  }
  ln();
  ln("---");
  ln("*k6-report.js*");
  return L.join("\n");
}

const renderJSON = (r, analysis) =>
  JSON.stringify({ parsed: r, analysis }, null, 2);

function generateDashboard(db) {
  const types = [...new Set(db.map((e) => e.type))].sort();
  const latest = db[db.length - 1];
  const safeDb = JSON.stringify(db)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e");
  const safeTypes = JSON.stringify(types);

  const typeSummary = types
    .map((t) => {
      const runs = db.filter((e) => e.type === t);
      const last = runs[runs.length - 1];
      const validRuns = runs.filter((e) => e.metrics.p95 != null);
      const avgP95 = validRuns.length
        ? validRuns.reduce((s, e) => s + (e.metrics.p95 ?? 0), 0) /
          validRuns.length
        : NaN;
      return `<div onclick="setType('${t}')" style="background:#0f172a;border:1px solid #1e293b;border-radius:12px;padding:16px;cursor:pointer;transition:border-color .15s" onmouseover="this.style.borderColor='${HC.type(t)}'" onmouseout="this.style.borderColor='#1e293b'">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><span style="font-size:12px;font-weight:600;color:${HC.type(t)};text-transform:uppercase;letter-spacing:.06em">${t}</span><span style="font-size:22px;font-weight:800;color:${HC.grade(last?.grade ?? "\u2014")}">${last?.grade ?? "\u2014"}</span></div>
      <div style="font-size:24px;font-weight:700;color:#e2e8f0;line-height:1">${runs.length}</div><div style="font-size:11px;color:#475569;margin-bottom:8px">runs</div>
      <div style="font-size:12px;color:#64748b">avg p95 <span style="color:#94a3b8;font-weight:600">${isNaN(avgP95) ? "\u2014" : Math.round(avgP95) + "ms"}</span></div>
    </div>`;
    })
    .join("");

  const tableRows = [...db]
    .reverse()
    .slice(0, 100)
    .map(
      (e) => `
    <tr onclick="window.location='${escHtml(e.reportPath)}'" style="cursor:pointer;border-bottom:1px solid #1e293b;transition:background .1s" onmouseover="this.style.background='#0f172a'" onmouseout="this.style.background='transparent'">
      <td style="padding:11px 14px;font-size:12px;color:#64748b;white-space:nowrap">${fmtDateShort(e.timestamp)}</td>
      <td style="padding:11px 8px"><span style="padding:2px 8px;border-radius:5px;background:${HC.type(e.type)}22;color:${HC.type(e.type)};font-size:11px;font-weight:600">${escHtml(e.type)}</span></td>
      <td style="padding:11px 8px;font-size:13px;color:#e2e8f0;font-weight:500">${escHtml(e.name)}</td>
      <td style="padding:11px 8px;text-align:center;font-size:20px;font-weight:800;color:${HC.grade(e.grade)}">${e.grade}</td>
      <td style="padding:11px 8px;font-size:13px;color:${(e.metrics.p95 ?? 0) > 500 ? "#ef4444" : (e.metrics.p95 ?? 0) > 250 ? "#f59e0b" : "#94a3b8"};font-weight:500">${fmt(e.metrics.p95)}</td>
      <td style="padding:11px 8px;font-size:13px;color:#94a3b8">${e.metrics.rps?.toFixed(1) ?? "\u2014"}</td>
      <td style="padding:11px 8px;font-size:13px;color:${(e.metrics.errorRate ?? 0) > 0 ? "#ef4444" : "#22c55e"}">${(e.metrics.errorRate ?? 0).toFixed(2)}%</td>
      <td style="padding:11px 8px;font-size:13px;color:${e.metrics.thresholdsFailed > 0 ? "#ef4444" : "#22c55e"}">${e.metrics.thresholdsPassed}/${e.metrics.thresholdsPassed + e.metrics.thresholdsFailed}</td>
      <td style="padding:11px 14px;text-align:right"><a href="${escHtml(e.reportPath)}" style="color:#0ea5e9;font-size:12px;text-decoration:none" onclick="event.stopPropagation()">Open \u2192</a></td>
    </tr>`,
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>k6 Dashboard</title>
<script src="https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js"><\/script>
<style>*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;background:#020817;color:#e2e8f0;min-height:100vh}.w{max-width:1200px;margin:0 auto;padding:36px 22px}.card{background:#060d1a;border:1px solid #1e293b;border-radius:14px;padding:22px}h2{font-size:11px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:#334155;margin-bottom:14px}table{width:100%;border-collapse:collapse}canvas{max-height:200px}::-webkit-scrollbar{width:5px;height:5px}::-webkit-scrollbar-track{background:#0f172a}::-webkit-scrollbar-thumb{background:#1e293b;border-radius:3px}</style>
</head><body>
<div style="background:linear-gradient(135deg,#0f172a,#020817);border-bottom:1px solid #1e293b;padding:28px 22px">
  <div style="max-width:1200px;margin:0 auto;display:flex;align-items:flex-end;justify-content:space-between;flex-wrap:wrap;gap:18px">
    <div><div style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:#0ea5e9;font-weight:600;margin-bottom:7px">Performance History</div><h1 style="font-size:clamp(22px,4vw,34px);font-weight:800;letter-spacing:-.03em;color:#f8fafc">k6 Dashboard</h1><div style="margin-top:5px;font-size:12px;color:#475569">Updated ${new Date().toLocaleString()}</div></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      <div style="background:#0f172a;border:1px solid #1e293b;border-radius:11px;padding:14px 18px;text-align:center"><div style="font-size:24px;font-weight:700;color:#e2e8f0">${db.length}</div><div style="font-size:11px;color:#475569">Total Runs</div></div>
      <div style="background:#0f172a;border:1px solid #1e293b;border-radius:11px;padding:14px 18px;text-align:center"><div style="font-size:24px;font-weight:700;color:#e2e8f0">${types.length}</div><div style="font-size:11px;color:#475569">Test Types</div></div>
      <div style="background:#0f172a;border:1px solid #1e293b;border-radius:11px;padding:14px 18px;text-align:center"><div style="font-size:24px;font-weight:700;color:${HC.grade(latest?.grade ?? "\u2014")}">${latest?.grade ?? "\u2014"}</div><div style="font-size:11px;color:#475569">Latest Grade</div></div>
    </div>
  </div>
</div>
<div class="w">
  <div id="tabs" style="display:flex;gap:7px;flex-wrap:wrap;margin-bottom:22px"></div>
  ${types.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:11px;margin-bottom:20px">${typeSummary}</div>` : ""}
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:20px">
    <div class="card"><h2>p95 Latency (ms)</h2><canvas id="c-p95"></canvas></div>
    <div class="card"><h2>Requests / sec</h2><canvas id="c-rps"></canvas></div>
    <div class="card"><h2>Error Rate (%)</h2><canvas id="c-err"></canvas></div>
    <div class="card"><h2>Overall Score</h2><canvas id="c-score"></canvas></div>
  </div>
  <div class="card">
    <h2 id="table-title">All Runs</h2>
    <div style="overflow-x:auto">
      <table>
        <thead><tr style="border-bottom:1px solid #1e293b">
          ${["Date", "Type", "Name", "Grade", "p95", "Req/s", "Errors", "Thresholds", ""].map((h) => `<th style="padding:9px ${h ? "8px" : "14px"};text-align:${h === "Grade" ? "center" : h === "" ? "right" : "left"};font-size:10px;font-weight:600;color:#334155;letter-spacing:.07em;white-space:nowrap">${h}</th>`).join("")}
        </tr></thead>
        <tbody id="tbody">${tableRows}</tbody>
      </table>
    </div>
  </div>
</div>
<script>
const DB=${safeDb};
const TYPES=${safeTypes};
let current="all";
const charts={};
const palette=["#06b6d4","#f59e0b","#8b5cf6","#22c55e","#ef4444","#0ea5e9","#ec4899","#84cc16"];
const typeColor={load:"#06b6d4",stress:"#f59e0b",soak:"#8b5cf6",spike:"#ef4444",browser:"#22c55e",smoke:"#64748b",general:"#94a3b8"};
const gradeColor={A:"#22c55e",B:"#06b6d4",C:"#f59e0b",D:"#ef4444",F:"#ef4444"};
const fmtMs=ms=>ms==null?"\u2014":ms>=1000?(ms/1000).toFixed(2)+"s":Math.round(ms)+"ms";
const fmtD=iso=>{const d=new Date(iso);return d.toLocaleDateString("en-GB",{day:"2-digit",month:"short"})+" "+d.toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"});};

const OPTS={responsive:true,maintainAspectRatio:true,plugins:{legend:{labels:{color:"#475569",font:{size:10},boxWidth:8,padding:12}}},scales:{x:{ticks:{color:"#334155",font:{size:9},maxTicksLimit:8},grid:{color:"#0f172a"}},y:{ticks:{color:"#334155",font:{size:9}},grid:{color:"#1e293b"},suggestedMin:0}}};

function getRuns(type){return(type==="all"?DB:DB.filter(e=>e.type===type)).slice(-40);}

function getDatasets(runs,key,multi){
  if(!multi){
    const col=typeColor[current]||"#0ea5e9";
    return[{label:key,data:runs.map(e=>key==="score"?e.score:(e.metrics[key]??null)),borderColor:col,backgroundColor:col+"18",borderWidth:2,pointRadius:2.5,tension:.35,fill:true}];
  }
  const names=[...new Set(runs.map(e=>e.name))];
  return names.map((name,i)=>({
    label:name,
    data:runs.map(e=>e.name===name?(key==="score"?e.score:(e.metrics[key]??null)):null),
    borderColor:palette[i%palette.length],backgroundColor:"transparent",borderWidth:2,pointRadius:2.5,tension:.35,fill:false,spanGaps:false
  }));
}

function redrawCharts(type){
  const runs=getRuns(type); const multi=type==="all";
  const labels=runs.map(e=>fmtD(e.timestamp));
  [["c-p95","p95"],["c-rps","rps"],["c-err","errorRate"],["c-score","score"]].forEach(([id,key])=>{
    const ctx=document.getElementById(id)?.getContext("2d"); if(!ctx)return;
    if(charts[id])charts[id].destroy();
    charts[id]=new Chart(ctx,{type:"line",data:{labels,datasets:getDatasets(runs,key,multi)},options:OPTS});
  });
}

function updateTable(type){
  const rows=(type==="all"?[...DB]:[...DB].filter(e=>e.type===type)).reverse().slice(0,100);
  document.getElementById("table-title").textContent=type==="all"?"All Runs":type[0].toUpperCase()+type.slice(1)+" Runs ("+rows.length+")";
  document.getElementById("tbody").innerHTML=rows.map(e=>"<tr onclick=\"window.location='"+e.reportPath+"'\" style=\"cursor:pointer;border-bottom:1px solid #1e293b\" onmouseover=\"this.style.background='#0f172a'\" onmouseout=\"this.style.background='transparent'\">"+
    "<td style=\"padding:10px 14px;font-size:12px;color:#64748b;white-space:nowrap\">"+fmtD(e.timestamp)+"</td>"+
    "<td style=\"padding:10px 8px\"><span style=\"padding:2px 8px;border-radius:5px;background:"+(typeColor[e.type]||"#94a3b8")+"22;color:"+(typeColor[e.type]||"#94a3b8")+";font-size:11px;font-weight:600\">"+e.type+"</span></td>"+
    "<td style=\"padding:10px 8px;font-size:13px;color:#e2e8f0\">"+e.name+"</td>"+
    "<td style=\"padding:10px 8px;text-align:center;font-size:20px;font-weight:800;color:"+(gradeColor[e.grade]||"#94a3b8")+"\">"+e.grade+"</td>"+
    "<td style=\"padding:10px 8px;font-size:13px;color:"+((e.metrics.p95||0)>500?"#ef4444":(e.metrics.p95||0)>250?"#f59e0b":"#94a3b8")+"\">"+fmtMs(e.metrics.p95)+"</td>"+
    "<td style=\"padding:10px 8px;font-size:13px;color:#94a3b8\">"+(e.metrics.rps?.toFixed(1)||"\u2014")+"</td>"+
    "<td style=\"padding:10px 8px;font-size:13px;color:"+((e.metrics.errorRate||0)>0?"#ef4444":"#22c55e")+"\">"+((e.metrics.errorRate||0).toFixed(2))+"%</td>"+
    "<td style=\"padding:10px 8px;font-size:13px;color:"+(e.metrics.thresholdsFailed>0?"#ef4444":"#22c55e")+"\">"+e.metrics.thresholdsPassed+"/"+(e.metrics.thresholdsPassed+e.metrics.thresholdsFailed)+"</td>"+
    "<td style=\"padding:10px 14px;text-align:right\"><a href=\""+e.reportPath+"\" style=\"color:#0ea5e9;font-size:12px;text-decoration:none\" onclick=\"event.stopPropagation()\">\u2192</a></td>"+
    "</tr>").join("");
}

function setType(type){
  current=type;
  document.querySelectorAll(".tab-btn").forEach(b=>{
    const t=b.dataset.type; const active=t===type;
    b.style.borderColor=active?"#0ea5e9":"#1e293b";
    b.style.background=active?"#0ea5e922":"transparent";
    b.style.color=active?"#0ea5e9":"#64748b";
  });
  redrawCharts(type); updateTable(type);
}

const tabsEl=document.getElementById("tabs");
["all",...TYPES].forEach(t=>{
  const b=document.createElement("button");
  b.className="tab-btn"; b.dataset.type=t;
  b.textContent=t==="all"?"All Runs":t;
  b.style.cssText="padding:6px 14px;border-radius:7px;border:1px solid #1e293b;background:transparent;color:#64748b;font-size:12px;cursor:pointer;transition:all .15s;font-family:inherit";
  b.onclick=()=>setType(t);
  tabsEl.appendChild(b);
});

setType("all");
<\/script>
</body></html>`;
}

function serveReports(port, openPath = "/") {
  const MIME = {
    ".html": "text/html",
    ".json": "application/json",
    ".js": "text/javascript",
    ".css": "text/css",
  };
  const server = http.createServer((req, res) => {
    let urlPath = req.url.split("?")[0];
    if (urlPath === "/") urlPath = "/index.html";
    const fp = path.join(REPORTS_DIR, urlPath);
    if (!fp.startsWith(path.resolve(REPORTS_DIR))) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    if (!fs.existsSync(fp)) {
      res.writeHead(404);
      res.end(`Not found: ${urlPath}`);
      return;
    }
    res.writeHead(200, {
      "Content-Type":
        (MIME[path.extname(fp)] ?? "text/plain") + "; charset=utf-8",
    });
    res.end(fs.readFileSync(fp));
  });
  server.listen(port, "127.0.0.1", () => {
    const base = `http://localhost:${port}`;
    process.stderr.write(
      `\n  \u2713 Reports server  \u2192  ${base}\n  \u2713 This report     \u2192  ${base}${openPath}\n  \u2713 Dashboard       \u2192  ${base}/\n  Press Ctrl+C to stop.\n\n`,
    );
    openBrowser(`${base}${openPath}`);
  });
  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      process.stderr.write(`Port ${port} in use. Try --port=${port + 1}\n`);
      process.exit(1);
    }
  });
}

function openBrowser(url) {
  const cmd =
    process.platform === "win32"
      ? `start "" "${url}"`
      : process.platform === "darwin"
        ? `open "${url}"`
        : `xdg-open "${url}"`;
  exec(cmd, (err) => {
    if (err) process.stderr.write(`Could not open browser: ${err.message}\n`);
  });
}

async function main() {
  if (DASHBOARD_ONLY) {
    const db = loadDb();
    if (!db.length) {
      console.error("No runs yet. Run a test first.");
      process.exit(1);
    }
    ensureDir(REPORTS_DIR);
    fs.writeFileSync(DASH_FILE, generateDashboard(db), "utf8");
    process.stderr.write(`  Dashboard \u2192 ${DASH_FILE}\n`);
    if (!NO_SERVE) serveReports(PORT, "/");
    else console.log(`Dashboard saved \u2192 ${DASH_FILE}`);
    return;
  }

  let raw = "";
  if (INPUT_FILE) {
    const fp = path.resolve(INPUT_FILE);
    if (!fs.existsSync(fp)) {
      console.error(`File not found: ${fp}`);
      process.exit(1);
    }
    raw = fs.readFileSync(fp, "utf8");
  } else if (!process.stdin.isTTY) {
    raw = await new Promise((resolve) => {
      let buf = "";
      process.stdin.on("data", (chunk) => {
        const s = chunk.toString();
        process.stderr.write(s);
        buf += s;
      });
      process.stdin.on("end", () => resolve(buf));
    });
  } else {
    console.error(
      [
        "",
        "  k6 Performance Reporter",
        "",
        "  Basic:",
        "    node k6-report.js result.txt",
        "    k6 run script.js 2>&1 | node k6-report.js --format=html",
        "",
        "  With history:",
        "    node k6-report.js result.txt --format=html --type=load   --name=homepage",
        "    node k6-report.js result.txt --format=html --type=stress --name=checkout",
        "    node k6-report.js result.txt --format=html --type=soak   --name=api",
        "    node k6-report.js result.txt --format=html --type=browser --name=landing",
        "",
        "  Dashboard:",
        "    node k6-report.js --dashboard",
        "",
        "  Flags: --format=html|markdown|json|console  --port=3333  --no-serve  --out=path",
        "",
      ].join("\n"),
    );
    process.exit(1);
  }

  const parsed = parseK6Output(raw);
  const analysis = analyze(parsed);

  const ts = new Date().toISOString();
  const safeTs = ts.replace(/[:.]/g, "-");
  const typeDir = path.join(REPORTS_DIR, TEST_TYPE);
  const baseName = `${TEST_NAME}-${safeTs}`;
  ensureDir(typeDir);

  const db = loadDb();
  const currentMx = extractMetrics(parsed, analysis);
  const prevRuns = db.filter(
    (e) => e.type === TEST_TYPE && e.name === TEST_NAME,
  );
  const prevRun = prevRuns.length > 0 ? prevRuns[prevRuns.length - 1] : null;
  const comparison = buildComparison(prevRun, currentMx, analysis.overall);

  let output;
  const ext =
    FORMAT === "html"
      ? "html"
      : FORMAT === "markdown"
        ? "md"
        : FORMAT === "json"
          ? "json"
          : null;

  if (FORMAT === "html") {
    output = renderHTML(parsed, analysis, {
      comparison,
      type: TEST_TYPE,
      name: TEST_NAME,
    });
  } else if (FORMAT === "markdown") {
    output = renderMarkdown(parsed, analysis);
  } else if (FORMAT === "json") {
    output = renderJSON(parsed, analysis);
  } else {
    output = renderConsole(parsed, analysis);
  }

  const outPath = OUT_FILE
    ? path.resolve(OUT_FILE)
    : ext
      ? path.join(typeDir, `${baseName}.${ext}`)
      : null;
  if (outPath) {
    fs.writeFileSync(outPath, output, "utf8");
    process.stderr.write(`  Saved \u2192 ${outPath}\n`);
  }

  if (FORMAT === "html" || FORMAT === "json") {
    const relPath = `${TEST_TYPE}/${baseName}.${ext || "html"}`;
    const entry = {
      id: safeTs,
      timestamp: ts,
      type: TEST_TYPE,
      name: TEST_NAME,
      grade: analysis.overallGrade,
      score: analysis.overall,
      verdict: analysis.verdict,
      metrics: currentMx,
      reportPath: relPath,
    };
    const updatedDb = [...db, entry];
    saveDb(updatedDb);
    fs.writeFileSync(DASH_FILE, generateDashboard(updatedDb), "utf8");
    process.stderr.write(`  Dashboard \u2192 ${DASH_FILE}\n`);

    if (prevRun) {
      const p95d = comparison?.deltas.p95;
      const arrow = p95d
        ? p95d.improved
          ? `\u2193 ${Math.abs(p95d.diff).toFixed(0)}ms better`
          : `\u2191 ${Math.abs(p95d.diff).toFixed(0)}ms worse`
        : "\u2014";
      process.stderr.write(
        `  vs prev run: p95 ${arrow} | score ${prevRun.score} \u2192 ${analysis.overall} | grade ${prevRun.grade} \u2192 ${analysis.overallGrade}\n`,
      );
    } else {
      process.stderr.write(
        `  First run for ${TEST_TYPE}/${TEST_NAME} \u2014 baseline established.\n`,
      );
    }
  }

  if (FORMAT === "html") {
    if (NO_SERVE) {
      console.log(`Report \u2192 ${outPath}`);
    } else {
      serveReports(PORT, `/${TEST_TYPE}/${baseName}.html`);
    }
  } else {
    console.log(output);
  }
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
