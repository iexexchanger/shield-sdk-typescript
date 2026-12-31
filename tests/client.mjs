import { test } from "node:test";
import { strict as assert } from "node:assert";
import { inspect } from "node:util";
import { Shield, ShieldError } from "../dist/index.js";
import { contractResponse } from "./http-fixture.js";

const local = Shield.local();

const settings = {
  apiKey: "test_only_" + "y".repeat(34),
  baseUrl: "https://shield.example/s/" + "e".repeat(64),
  policyVersion: 1,
  mode: "enforce",
};

test("Reuses one service per resource without exposing connection settings", () => {
  const client = Shield.connect(settings);
  for (const name of ["checks", "events", "mail", "reports", "exports", "diagnostics"]) {
    const service = client[name];
    assert.strictEqual(client[name], service);
    for (const view of [JSON.stringify(service), inspect(service, { depth: 5 })]) {
      assert.equal(view.includes(settings.apiKey), false);
      assert.equal(view.includes(settings.baseUrl), false);
    }
  }
  assert.equal("assess" in client, false);
  assert.equal("read" in client.reports, false);
  const salt = "s".repeat(32);
  assert.deepEqual(
    client.mail.features("one@example.org", salt),
    local.mail.features("one@example.org", salt),
  );
});

test("Requires a caller-owned key when creating or cancelling an export", async (t) => {
  const calls = t.mock.method(globalThis, "fetch", async () => contractResponse({}));
  const exports = Shield.connect(settings).exports;
  const query = { from: "2026-01-01T00:00:00Z", to: "2026-01-02T00:00:00Z" };
  for (const key of [undefined, null, ""]) {
    await assert.rejects(exports.create("summary", query, "csv", key), /invalid_idempotency_key/);
    await assert.rejects(exports.cancel("c".repeat(64), key), /invalid_idempotency_key/);
  }
  assert.equal(calls.mock.callCount(), 0);
});

test("Routes every named report to its fixed endpoint and rejects mismatched responses", async (t) => {
  const sent = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    sent.push([url, options.headers["Idempotency-Key"]]);
    return contractResponse({});
  });
  const reports = Shield.connect(settings).reports;
  const query = { from: "2026-01-01T00:00:00Z", to: "2026-01-02T00:00:00Z" };
  const methods = [
    "summary",
    "attempts",
    "timeseries",
    "breakdown",
    "campaigns",
    "registrations",
    "mail",
    "network",
    "exchange",
    "coverage",
    "effectiveness",
    "usage",
    "catalog",
    "assessment",
    "campaign",
    "changes",
  ];
  for (const name of methods) {
    const params =
      name === "catalog"
        ? []
        : name === "changes"
          ? [undefined, 25]
          : ["assessment", "campaign"].includes(name)
            ? ["ref_1"]
            : [query];
    await assert.rejects(
      reports[name](...params, "read_" + name),
      (error) => error instanceof ShieldError && error.message === "invalid_response",
    );
    assert.deepEqual(sent.at(-1), [settings.baseUrl + "/v1/reports/" + name, "read_" + name]);
  }
  assert.equal(sent.length, methods.length);
});

test("Server configuration rejects lossy revisions and incomplete settings at startup", () => {
  const env = {
    SHIELD_API_KEY: settings.apiKey,
    SHIELD_URL: settings.baseUrl,
    SHIELD_MODE: "shadow",
    SHIELD_POLICY_VERSION: "4",
  };
  const client = Shield.fromEnvironment(env);
  assert.equal(client.reports, client.reports);
  const invalid = [
    { SHIELD_DOMAIN: "name@example.org" },
    { SHIELD_ENVIRONMENT: "" },
    { SHIELD_LANGUAGE: "de" },
    { SHIELD_MODE: "disabled" },
    ...["04", "4.5", "4e2", "4x", "0", "2147483648"].map((version) => ({
      SHIELD_POLICY_VERSION: version,
    })),
    ...Object.keys(env).map((name) => ({ [name]: undefined })),
  ];
  for (const override of invalid) {
    assert.throws(
      () => Shield.fromEnvironment({ ...env, ...override }),
      (error) => error instanceof ShieldError && error.message === "invalid_configuration",
    );
  }
});
