import assert from "node:assert/strict";
import { test } from "node:test";

import { fromObject, fromPolling, fromSse } from "../src/adapters.js";

test("fromObject delivers the state once", async () => {
  const got = [];
  fromObject({ metrics: [] }, (s) => got.push(s));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(got.length, 1);
});

test("fromPolling sends the ETag back and skips a 304", async () => {
  const calls = [];
  const replies = [
    { status: 200, etag: '"a"', body: { metrics: [{ code: "x", value: 1 }] } },
    { status: 304 },
    { status: 200, etag: '"b"', body: { metrics: [{ code: "x", value: 2 }] } },
  ];
  const fetchImpl = async (url, opts) => {
    calls.push(opts.headers["If-None-Match"] ?? null);
    const r = replies.shift() ?? { status: 304 };
    return { status: r.status, headers: { get: () => r.etag ?? null }, json: async () => r.body };
  };
  const got = [];
  const feed = fromPolling("/status", (s) => got.push(s.metrics[0].value), { intervalMs: 5, fetchImpl });
  await new Promise((r) => setTimeout(r, 60));
  feed.close();
  assert.deepEqual(got, [1, 2]);
  assert.deepEqual(calls.slice(0, 3), [null, '"a"', '"a"']);
});

test("fromPolling reports errors and keeps going", async () => {
  let n = 0;
  const errors = [];
  const fetchImpl = async () => {
    n++;
    return { status: 502, headers: { get: () => null } };
  };
  const feed = fromPolling("/status", () => {}, { intervalMs: 5, fetchImpl, onError: (e) => errors.push(e.message) });
  await new Promise((r) => setTimeout(r, 40));
  feed.close();
  assert.ok(n >= 2);
  assert.equal(errors[0], "HTTP 502");
});

test("fromSse parses status and face events", () => {
  const listeners = {};
  class FakeSource {
    constructor(url) {
      this.url = url;
    }
    addEventListener(name, fn) {
      listeners[name] = fn;
    }
    close() {
      this.closed = true;
    }
  }
  const states = [];
  const events = [];
  const feed = fromSse("/sse", (s) => states.push(s), { onEvent: (e) => events.push(e), EventSourceImpl: FakeSource });
  listeners.status({ data: '{"metrics":[{"code":"q","value":70}]}' });
  listeners["face.event"]({ data: '{"kind":"merge","valence":1}' });
  feed.close();
  assert.equal(states[0].metrics[0].value, 70);
  assert.equal(events[0].kind, "merge");
});
