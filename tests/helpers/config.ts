export const BASE_URL = __ENV.BASE_URL || "http://localhost:4000";
export const FRONTEND_URL = __ENV.FRONTEND_URL || "http://localhost:3000";

export const THRESHOLDS = {
  
  http_req_duration: ["p(95)<500"],// 95% of requests must complete under 500ms
  
  http_req_failed: ["rate<0.01"],// Less than 1% of requests can fail, we may twik later though
};

export const STRICT_THRESHOLDS = {
  http_req_duration: ["p(95)<250", "p(99)<500"], //we are using this to be sure that its Fast for almost everyone AND not catastrophic for anyone
  http_req_failed: ["rate<0.005"],
};
