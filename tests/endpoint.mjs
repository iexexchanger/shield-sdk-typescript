import { contractResponse } from "./http-fixture.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inspect } from "node:util";
import test from "node:test";
import { Shield, ShieldError } from "../dist/index.js";

const cases = JSON.parse(
  readFileSync(new URL("./fixtures/sdk/endpoint-contract.json", import.meta.url), "utf8"),
);
const { route } = cases;
const config = { apiKey: "x".repeat(48), policyVersion: 1, mode: "enforce", maxRetries: 2 };

test("Rejects arbitrary paths before URL normalization", () => {
  const invalid = [...cases.invalid, "https://api.example/s/" + route.toUpperCase()];
  for (const template of invalid) {
    const baseUrl = template.replace("{route}", route);
    assert.throws(
      () => Shield.connect({ ...config, baseUrl }),
      (error) =>
        error instanceof ShieldError &&
        error.message === "invalid_configuration" &&
        !inspect(error).includes(route),
    );
  }
});

test("Keeps the private connection URL out of transport errors", async (t) => {
  const baseUrl = "https://api.example/s/" + route;
  const client = Shield.connect({ ...config, baseUrl, maxRetries: 0 });
  t.mock.method(globalThis, "fetch", async (url) => {
    throw new Error(url);
  });
  await assert.rejects(
    client.events.send({ event_id: "demo" }, "operation_2"),
    (error) =>
      error instanceof ShieldError &&
      error.message === "transport_failed" &&
      !inspect(error).includes(route),
  );
});

test("Rejects truncated and intermediary-generated acknowledgments", async (t) => {
  const client = Shield.connect({ ...config, baseUrl: "https://api.example/s/" + route });
  const receipt = { code: "event_accepted", event_id: "demo", language: "en", message: "Done" };
  const valid = JSON.stringify(receipt);
  const replies = [
    Response.json(receipt, { status: 202 }),
    Response.json(receipt, { status: 202, headers: { "X-Shield-Contract": "1.6" } }),
    contractResponse(receipt, { status: 200 }),
    new Response(valid, {
      status: 202,
      headers: { "X-Shield-Contract": "2.0", "Content-Type": "text/html" },
    }),
    contractResponse(receipt, {
      status: 202,
      headers: { "Content-Length": String(valid.length + 1) },
    }),
    contractResponse(receipt, { status: 202, headers: { "Content-Length": "invalid" } }),
    contractResponse({ ...receipt, message: "Bearer " + config.apiKey }, { status: 202 }),
    contractResponse({ ...receipt, message: "Error /s/" + route }, { status: 202 }),
  ];
  const transport = t.mock.method(globalThis, "fetch", async () => replies.shift());
  const count = replies.length;
  for (let n = 0; n < count; n++) {
    await assert.rejects(
      client.events.send({ event_id: "demo" }, "operation_3"),
      (error) =>
        error instanceof ShieldError &&
        error.message === "invalid_response" &&
        !error.retryable &&
        error.recoveryAction() === "reconcile" &&
        !inspect(error).includes(config.apiKey) &&
        !inspect(error).includes(route),
    );
    assert.equal(transport.mock.callCount(), n + 1);
  }
});

test("Checks compressed and uncompressed Russian response lengths in bytes", async (t) => {
  const client = Shield.connect({ ...config, baseUrl: "https://api.example/s/" + route });
  const message = "Событие принято.";
  const body = JSON.stringify({
    code: "event_accepted",
    event_id: "demo",
    language: "ru",
    message,
  });
  for (const fields of [
    { "Content-Length": String(Buffer.byteLength(body)) },
    { "Content-Length": "80", "Content-Encoding": "gzip" },
  ]) {
    const headers = {
      ...fields,
      "X-Shield-Contract": "2.0",
      "Content-Type": "application/json; charset=utf-8",
    };
    const transport = t.mock.method(
      globalThis,
      "fetch",
      async () => new Response(body, { status: 202, headers }),
    );
    const reply = await client.events.send({ event_id: "demo" }, "operation_ru", "ru");
    assert.equal(reply.message, message);
    transport.mock.restore();
  }
});

test("Stops retries when a slow transport fails after the deadline", async (t) => {
  const client = Shield.connect({
    ...config,
    baseUrl: "https://api.example/s/" + "f".repeat(64),
    deadlineMs: 100,
  });
  const transport = t.mock.method(globalThis, "fetch", async () => {
    await new Promise((resolve) => setTimeout(resolve, 125));
    throw new Error(route);
  });
  await assert.rejects(
    client.events.send({ event_id: "demo" }, "operation_4"),
    (error) => error instanceof ShieldError && error.message === "deadline_exceeded",
  );
  assert.equal(transport.mock.callCount(), 1);
});

test("Cancels a slow response stream when the budget expires", async (t) => {
  const client = Shield.connect({
    ...config,
    baseUrl: "https://api.example/s/" + "f".repeat(64),
    deadlineMs: 100,
  });
  let cancelled = false;
  let timer;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(Buffer.from('{"code":"event_accepted","event_id":"demo"}'));
      timer = setTimeout(() => controller.close(), 300);
    },
    cancel() {
      clearTimeout(timer);
      cancelled = true;
    },
  });
  const transport = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(body, { status: 202 }),
  );
  await assert.rejects(
    client.events.send({ event_id: "demo" }, "operation_5"),
    (error) => error instanceof ShieldError && error.message === "deadline_exceeded",
  );
  assert.ok(cancelled);
  assert.equal(transport.mock.callCount(), 1);
});

test("Preserves the private endpoint and rejects redirects", async (t) => {
  for (const template of cases.valid) {
    const baseUrl = template.replace("{route}", route);
    const client = Shield.connect({ ...config, baseUrl });
    assert.ok(!inspect(client, { showHidden: true }).includes(route));
    const calls = [];
    const transport = t.mock.method(globalThis, "fetch", async (url, request) => {
      calls.push({ url, redirect: request.redirect });
      return contractResponse(
        { message: route },
        { status: 307, headers: { Location: "https://other.example/" } },
      );
    });
    await assert.rejects(
      client.events.send({ event_id: "demo" }, "operation_1"),
      (error) =>
        error instanceof ShieldError && error.status === 307 && !inspect(error).includes(route),
    );
    assert.deepEqual(calls, [{ url: baseUrl + "/v1/events", redirect: "manual" }]);
    transport.mock.restore();
  }
});
