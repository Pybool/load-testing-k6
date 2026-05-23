import { sleep } from "k6";
import http from "k6/http";
import { Trend } from "k6/metrics";
import { BASE_URL } from "../helpers/config";
import { assertStatus, assertFast, assertJsonBody } from "../helpers/checks";
/* @ts-ignore */
import { randomIntBetween } from "https://jslib.k6.io/k6-utils/1.2.0/index.js";

const productListDuration = new Trend("product_list_duration");

export function browseProducts() {
    const res = http.get(`${BASE_URL}/api/products?page=1&limit=10`);
    productListDuration.add(res.timings.duration);
    assertStatus(res, 200, "product list");
    assertJsonBody(res);
    assertFast(res, 500);
    sleep(randomIntBetween(1, 4));

    // Fetch a random product (IDs 1-20)
    const id = Math.ceil(Math.random() * 20);
    const single = http.get(`${BASE_URL}/api/products/${id}`);
    assertStatus(single, 200, `product ${id}`);
    sleep(randomIntBetween(1, 2));
}