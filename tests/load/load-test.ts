// /**
//  * LOAD TEST
//  * ---------
//  * Purpose : Simulate expected everyday traffic and verify the system handles
//  *           it within acceptable response time and error rate thresholds.
//  * When    : After smoke passes. Run in staging before release.
//  * Load    : Ramps to 50 VUs, sustains for 3 minutes, ramps down.
//  * Pass    : p95 < 500ms, error rate < 1%.
//  */
// import {  group } from "k6";
// import { Options } from "k6/options";
// import { THRESHOLDS } from "../helpers/config";
// import { login } from "../helpers/auth";
// import { SummaryData } from "../helpers/types";
// /* @ts-ignore */
// import { browseProducts } from "./browse-products-test";
// import { authentication, listAuthenticatedUsers } from "./authentication-test";

// export const options: Options = {
//   stages: [
//     { duration: "30s", target: 10 },  // Ramp up to 10 VUs
//     { duration: "1m", target: 30 },  // Ramp up to 30 VUs
//     { duration: "3m", target: 50 },  // Sustain at 50 VUs (normal load)
//     { duration: "5m", target: 100 },  // Sustain at 100 VUs (normal load)
//     { duration: "30s", target: 0 },  // Ramp down
//   ],
//   thresholds: {
//     ...THRESHOLDS,
//     product_list_duration: ["p(95)<400"],
//     login_duration: ["p(95)<600"],
//   },
// };

// export function setup() {
//   return login();
// }


// export default function (data: { token: string } | null) {


//   group("Browse products", () => {
//     browseProducts();
//   });

//   group("Authentication", () => {
//     authentication();
//   });

//   group("Authenticated request", () => {
//     listAuthenticatedUsers(data)
//   });
// }

// export function handleSummary(data: SummaryData) {
//   console.log("=== LOAD TEST SUMMARY ===");
//   console.log(`Total requests: ${data.metrics.http_reqs?.values?.count}`);
//   console.log(`Error rate:     ${(data.metrics.http_req_failed?.values?.rate ?? 0 * 100).toFixed(2)}%`);
//   console.log(`p95 duration:   ${data.metrics.http_req_duration?.values?.["p(95)"]?.toFixed(0)}ms`);
// }



import { group } from "k6"
import { Options, Stage } from "k6/options"
import { SummaryData } from "../helpers/types"
// import { THRESHOLDS } from "../helpers/config"

const THRESHOLDS = {
  http_req_duration: ["p(95)<350"]
}

export const options: Options = {
  stages: [
    { duration: "30s", target: 10 },
    { duration: "2m", target: 30 }
  ] as Stage[],

  thresholds: {
    ... THRESHOLDS,
    login_duration: ["p(95)<350"]
  }

}

export function setup():string {
  return "-------------------"
}

export default function () {
  group("Authentication", () => {

  })
}

export function handleSummary(data: SummaryData) {

}