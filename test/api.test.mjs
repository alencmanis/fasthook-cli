import assert from "node:assert/strict";
import test from "node:test";

import { apiRequest, buildApiUrl } from "../dist/api.js";

const API_ORIGIN = "https://api.fasthook.io";

test("relative API paths stay under the FastHook v1 base", () => {
  assert.equal(buildApiUrl("sources").pathname, "/v1/sources");
  assert.equal(buildApiUrl("/sources").pathname, "/v1/sources");
  assert.equal(buildApiUrl("/sources", { limit: "10" }).searchParams.get("limit"), "10");
});

test("same-origin absolute HTTPS API URLs are rejected", () => {
  const absoluteUrl = new URL("/v1/sources", API_ORIGIN).toString();
  assert.throws(
    () => buildApiUrl(absoluteUrl),
    /require a relative path/
  );
});

test("cross-origin API URLs are rejected before the API key can be attached", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("request must not be sent");
  };

  try {
    await assert.rejects(
      apiRequest({
        method: "GET",
        path: "https://example.invalid/collect",
        apiKey: "test-api-key"
      }),
      /require a relative path/
    );
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("plaintext HTTP API URLs are rejected before the API key can be attached", async () => {
  const insecureUrl = new URL("/v1/sources", API_ORIGIN);
  insecureUrl.protocol = "http:";
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("request must not be sent");
  };

  try {
    await assert.rejects(
      apiRequest({
        method: "GET",
        path: insecureUrl.toString(),
        apiKey: "test-api-key"
      }),
      /must use HTTPS/
    );
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("protocol-relative cross-origin URLs are rejected", () => {
  assert.throws(
    () => buildApiUrl("//example.invalid/collect"),
    /require a relative path/
  );
});

test("relative traversal cannot escape the FastHook v1 API base", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("request must not be sent");
  };

  try {
    for (const path of [
      "../admin",
      "%2e%2e/admin",
      "sources/../../admin",
      "..%2f..%2fadmin",
      "%2e%2e%5cadmin"
    ]) {
      await assert.rejects(
        apiRequest({ method: "GET", path, apiKey: "test-api-key" }),
        /unsafe traversal|must stay under \/v1\//
      );
    }
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
