import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Shield } from "../dist/index.js";

const local = Shield.local();

const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/sdk/site-diagnostics-contract.json", import.meta.url)),
);
const now = Math.floor(Date.now() / 3600000) * 3600000;
const hour = (n) => new Date(now + n * 3600000).toISOString().replace(".000", "");
const snapshot = { ...fixture, period_start: hour(-1), period_end: hour(0) };

test("Rejects hidden fields and invalid time boundaries in aggregates", async (t) => {
  const sent = [];
  const replies = [
    [202, { accepted: true }],
    [202, { accepted: true }],
    [202, { accepted: true }],
    [202, { accepted: false }],
    [202, { accepted: true, debug: true }],
    [200, { accepted: true }],
  ];
  t.mock.method(globalThis, "fetch", async (path, options) => {
    sent.push({ path, options });
    const [status, reply] = replies.shift();
    return new Response(JSON.stringify(reply), {
      status,
      headers: { "X-Shield-Contract": "2.0", "Content-Type": "application/json" },
    });
  });
  const client = Shield.connect({
    baseUrl: "https://api.example/s/" + "f".repeat(64),
    apiKey: "t".repeat(48),
    environment: "test",
    domain: "alpha.example",
    policyVersion: 1,
    mode: "enforce",
    language: "ru",
  });
  for (const mutate of [
    (s) => {
      s.address = "private@example.test";
    },
    (s) => {
      s.routes[2].flow_id = "sensitive";
    },
    (s) => {
      s.routes[2].late_checks = 12;
    },
    (s) => {
      s.routes[2].attempts = 9;
    },
    (s) => {
      s.routes.pop();
    },
    (s) => {
      s.routes.reverse();
    },
    (s) => {
      s.routes[0].attempts = -1;
    },
    (s) => {
      s.routes[0].assessed = "7";
    },
    (s) => {
      s.period_start = hour(-169);
    },
    (s) => {
      s.period_start = hour(-746);
      s.period_end = hour(-745);
    },
    (s) => {
      s.period_end = hour(1);
    },
    (s) => {
      s.period_end = hour(-1);
    },
    (s) => {
      s.mail.missing = 4;
    },
    (s) => {
      s.mail.sender_dns = "unit.example";
    },
    (s) => {
      s.mail.quarantined = 100000001;
    },
  ]) {
    const changed = structuredClone(snapshot);
    mutate(changed);
    assert.equal(local.diagnostics.valid(changed), false);
    await assert.rejects(client.diagnostics.publish(changed), /invalid_payload/);
  }
  assert.equal(sent.length, 0);
  await client.diagnostics.publish(snapshot);
  await client.diagnostics.publish(snapshot);
  await client.diagnostics.publish({ ...snapshot, inventory_complete: false });
  const keys = sent.map(({ options }) => options.headers["Idempotency-Key"]);
  assert.equal(keys[0], keys[1]);
  assert.notEqual(keys[1], keys[2]);
  assert.equal(sent[0].path, "https://api.example/s/" + "f".repeat(64) + "/v1/diagnostics");
  assert.deepEqual(JSON.parse(sent[0].options.body), snapshot);
  for (let i = 0; i < 3; ++i)
    await assert.rejects(client.diagnostics.publish(snapshot), /invalid_ack|invalid_response/);
});

test("Rejects inherited report fields and unexpected own properties", () => {
  for (const [section, field] of [
    ["document", "schema_version"],
    ["mail", "sender_dns"],
    ["route", "action"],
  ]) {
    const doc = structuredClone(snapshot);
    const target = section === "document" ? doc : section === "route" ? doc.routes[0] : doc.mail;
    Object.setPrototypeOf(target, { [field]: target[field] });
    delete target[field];
    target.private_id = "never-forward";
    assert.equal(local.diagnostics.valid(doc), false);
  }
});
