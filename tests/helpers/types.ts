export interface SummaryData {
  metrics: { [name: string]: Metric };
  root_group: Group;
  options: {
    summaryTrendStats: string[];
    summaryTimeUnit: string;
  };
  state: {
    isStdOutEnabled: boolean;
    isStdErrEnabled: boolean;
    testRunId: string;
  };
  setup_data?: unknown;
}

interface Metric {
  type: "trend" | "counter" | "gauge" | "rate";
  contains: "time" | "default" | "data";
  values: MetricValues;
  thresholds?: { [condition: string]: { ok: boolean } };
}

interface MetricValues {
  avg?: number;
  max?: number;
  med?: number;
  min?: number;
  "p(90)"?: number;
  "p(95)"?: number;
  "p(99)"?: number;
  count?: number;
  rate?: number;
  passes?: number;
  fails?: number;
  value?: number;
}

interface Group {
  name: string;
  path: string;
  id: string;
  groups: Group[];
  checks: Check[];
}

interface Check {
  name: string;
  path: string;
  id: string;
  passes: number;
  fails: number;
}
