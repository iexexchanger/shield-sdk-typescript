import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect } from "node:util";
import { Shield, ShieldError } from "../dist/index.js";
import { contractResponse } from "./http-fixture.js";

const values = {
  SHIELD_API_KEY: "test_" + "a".repeat(40),
  SHIELD_URL: "https://service.example/s/" + "b".repeat(64),
  SHIELD_MODE: "enforce",
  SHIELD_POLICY_VERSION: "23",
};

/**
 * Model a configuration provider or form library that throws while a value is read.
 * The message stands in for private application details that must stay local.
 */
function unreadable() {
  throw new Error("private input details");
}

test("A site configuration cannot inherit credentials or expose provider errors", () => {
  const broken = Object.defineProperty({ ...values }, "SHIELD_API_KEY", { get: unreadable });
  for (const settings of [null, Object.create(values), broken]) {
    assert.throws(
      () => Shield.fromEnvironment(settings),
      (error) =>
        error instanceof ShieldError &&
        error.message === "invalid_configuration" &&
        !inspect(error).includes("private input details"),
    );
  }
});

test("Manual configuration reads only SDK settings once and retains the original site", async (t) => {
  let reads = 0;
  const options = {
    get baseUrl() {
      reads++;
      return values.SHIELD_URL;
    },
    apiKey: values.SHIELD_API_KEY,
    policyVersion: 23,
    mode: "enforce",
    domain: "store.example",
    get database() {
      return unreadable();
    },
  };
  const client = Shield.connect(options);
  options.apiKey = "changed";
  options.domain = "another.example";
  let sent;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    sent = { url, ...options };
    return contractResponse(
      { event_id: "event_1", code: "event_accepted", language: "en", message: "OK" },
      { status: 202 },
    );
  });
  await client.events.send({ event_id: "event_1", policy_version: 17 }, "operation_1");
  assert.equal(reads, 1);
  assert.equal(sent.url, values.SHIELD_URL + "/v1/events");
  assert.equal(sent.headers.Authorization, "Bearer " + values.SHIELD_API_KEY);
  const body = JSON.parse(sent.body);
  assert.equal(body.domain, "store.example");
  assert.equal(body.policy_version, 17);
});

test("Invalid worker data and malformed commands never reach the network", async (t) => {
  const client = Shield.fromEnvironment(values);
  const calls = t.mock.method(globalThis, "fetch", unreadable);
  const policy = Object.defineProperty({}, "node_ref", { get: unreadable });
  for (const submit of [
    () => client.mail.acknowledge(policy, "policy_1"),
    () => client.checks.ip(undefined, "lookup_1"),
    () => client.checks.email(undefined, "lookup_2"),
    () => client.events.send(null, "event_1"),
  ]) {
    await assert.rejects(
      submit(),
      (error) =>
        error instanceof ShieldError &&
        error.message === "invalid_payload" &&
        !inspect(error).includes("private input details"),
    );
  }
  assert.equal(calls.mock.callCount(), 0);
});

test("The public entry point separates offline capabilities from authenticated operations", async (t) => {
  const api = await import("../dist/index.js");
  assert.deepEqual(Object.keys(api).sort(), ["Shield", "ShieldError"]);
  const sent = t.mock.method(globalThis, "fetch", unreadable);
  const offline = Shield.local();
  const online = Shield.fromEnvironment(values);
  for (const resource of [
    "network",
    "registration",
    "webhooks",
    "exchange",
    "integration",
    "mail",
    "diagnostics",
    "checks",
    "reports",
  ]) {
    assert.strictEqual(offline[resource], offline[resource]);
    assert.strictEqual(online[resource], online[resource]);
  }
  for (const [name, operation] of [
    ["checks", "assess"],
    ["mail", "policy"],
    ["diagnostics", "publish"],
    ["reports", "catalog"],
  ]) {
    assert.equal(operation in offline[name], false);
    assert.equal(typeof online[name][operation], "function");
  }
  assert.equal("events" in offline, false);
  assert.equal("exports" in offline, false);
  assert.equal(offline.checks.riskBand(70), "R5");
  assert.equal(online.checks.riskBand(70), "R5");
  assert.equal(sent.mock.callCount(), 0);
});
