import { test } from "node:test";
import { strict as assert } from "node:assert";
import { checkCommand, diagnosticsWindow } from "./diagnostics-fixture.js";
import { Shield } from "../dist/index.js";

const local = Shield.local();

test("Isolates privileges and requires a new decision after a failure or expiry", () => {
  const policy = local.registration.privilegePolicy("reserve", "team", 600, "review", true);
  assert.equal(policy.route(0, false, false), "owner_required");
  assert.equal(policy.route(59, true, false), "check");
  assert.equal(policy.route(60, true, true), "failure_review");
  assert.equal(policy.route(600, true, false), "deadline_review");
  assert.equal(local.registration.privilegePolicy("trial").route(60, false, true), "retry");
  for (const args of [
    ["visit"],
    ["trial", "team", 29],
    ["trial", "team", 86401],
    ["bonus", "team\n"],
    ["trial", "team", 1800, "allow"],
    ["trial", "team", 1800, "review", "yes"],
  ])
    assert.throws(() => local.registration.privilegePolicy(...args));
  assert.throws(() => policy.route(-1, true, false));
});

test("Checks aggregate diagnostics locally without credentials or network requests", () => {
  const { data, hour } = diagnosticsWindow();
  const check = local.diagnostics.inspect(data);
  assert.equal(check.status, "attention");
  assert.equal(check.attempts, 40);
  assert.deepEqual(check.issues[0], {
    reason: "ignored_decisions",
    affected: 4,
  });
  assert.equal(check.last_closed_hour, data.period_end);
  assert.throws(() => local.diagnostics.inspect({ ...data, secret: "private" }));
  for (const route of data.routes) {
    for (const key of Object.keys(route)) {
      if (key !== "action") route[key] = 0;
    }
  }
  data.mail = { ...data.mail, missing: 0, sender_dns: "pass" };
  assert.equal(local.diagnostics.inspect(data).status, "empty");
  data.period_start = hour(-27);
  data.period_end = hour(-26);
  assert.equal(local.diagnostics.inspect(data).issues[0].reason, "stale");
});

test("Node CLI validates bounded input and reports consistent and unresolved windows", () => {
  checkCommand(process.execPath, "../dist/check.js");
});
