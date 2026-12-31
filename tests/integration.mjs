import { acceptsDocument } from "../dist/core/protocol/input.js";
import { validAssessment } from "../dist/modules/checks/validation.js";
import { validEvent } from "../dist/modules/events/validation.js";
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { Shield } from "../dist/index.js";
import { validDetails } from "../dist/modules/checks/evidence.js";

const local = Shield.local();

const contract = JSON.parse(
  readFileSync(new URL("./fixtures/sdk/integration-contract.json", import.meta.url)),
);

test("Checks the route before transmission and on receipt", () => {
  for (const [action, routes] of Object.entries(contract.routes)) {
    for (const route of routes) {
      const value = local.integration.assessment(
        { action, email: { domain: "unit.example", address_ref: "mail" } },
        route,
      );
      assert.equal(value.sdk_version, "ts_1_0_0");
      assert.ok(acceptsDocument(value, validAssessment));
      assert.ok(validDetails(value));
      assert.equal(validDetails({ ...value, route_code: "hidden" }), false);
      assert.equal(validDetails({ ...value, schema_version: 2 }), false);
    }
  }
});

test("Rejects raw data in closed-hour summaries and individual events", () => {
  const accepts = (value) => acceptsDocument(value, validEvent);
  const event = local.integration.event(
    contract.event,
    "registration",
    "app",
    3,
    "backend",
    "a".repeat(64),
  );
  const summary = local.integration.event(contract.summary, "registration", "app", 4);
  assert.equal(event.event_id, contract.event.event_id);
  assert.equal(event.sequence, 3);
  assert.equal(summary.schema_version, 1);
  assert.equal(summary.event_source, "backend");
  assert.ok(accepts(summary));
  assert.ok(accepts(event));
  assert.equal(accepts({ ...summary, attempt_id: "hidden" }), false);
  assert.equal(accepts({ ...event, window: summary.window }), false);
  assert.equal(accepts({ ...event, stream_ref: undefined }), false);
  for (const bad of contract.invalid) {
    assert.equal(accepts({ ...event, ...bad }), false, JSON.stringify(bad));
  }
  for (const bad of contract.invalidWindow) {
    assert.equal(
      accepts({ ...summary, window: { ...summary.window, ...bad } }),
      false,
      JSON.stringify(bad),
    );
  }
});

test("Validates required fields and budget limits for eight local profiles", async () => {
  const profiles = JSON.parse(
    readFileSync(new URL("./fixtures/sdk/action-profiles-contract.json", import.meta.url)),
  );
  for (const [name, [action, route]] of Object.entries(profiles)) {
    const input = {
      action,
      channel: "web",
      flow_id: "flow",
      attempt_id: "attempt",
      actor: { type: "guest", session_ref: "session" },
      occurred_at: new Date().toISOString(),
      ...(action === "exchange.create"
        ? { exchange: { direction_ref: "pair", operation_ref: "order", active_unpaid_count: 0 } }
        : { email: { address_ref: "blind", domain: "unit.example" } }),
    };
    const prepared = local.integration.prepare(name, input);
    assert.equal(prepared.route_code, route);
    assert.equal(prepared.action, action);
    assert.deepEqual(local.integration.missingProfileFields(name, input), []);
    assert.throws(() => local.integration.prepare(name, { ...input, action: "unknown" }));
    assert.throws(() =>
      local.integration.prepare(name, { ...input, route_code: "security_notice" }),
    );
    delete input.actor;
    assert.ok(local.integration.missingProfileFields(name, input).includes("actor"));
    assert.throws(() => local.integration.prepare(name, input));
  }
  const usage = local.reports.forecast(1000, 700, 300, 100, 500, 30, 10);
  assert.equal(usage.status, "forecast");
  assert.equal(usage.remaining, 400);
  assert.equal(usage.seconds_left, 133);
  assert.ok(usage.anomaly);
  assert.equal(local.reports.forecast(500, 900, 500, 1, 30).status, "exhausted");
  assert.throws(() => local.reports.forecast(500, 900, 500, NaN, 30));
});

test("Rejects empty mail profiles and unsupported revisions before fetch", () => {
  const form = { action: "exchange.create", exchange: { active_unpaid_count: 0 } };
  assert.ok(acceptsDocument(form, validAssessment));
  for (const invalid of [{ email: {} }, { policy_version: 0 }, { policy_version: 2147483648 }]) {
    assert.equal(acceptsDocument({ ...form, ...invalid }, validAssessment), false);
  }
});

test("Separates signup assessment from authorization for the first costly action", async () => {
  const fixture = JSON.parse(
    readFileSync(new URL("./fixtures/sdk/registration-contract.json", import.meta.url)),
  );
  const accepts = (value) => acceptsDocument(value, validAssessment);
  assert.ok(accepts(fixture.signup));
  assert.ok(accepts({ ...fixture.signup, transition_ref: "ticket" }));
  assert.ok(accepts({ ...fixture.signup, step: "initial", transition_ref: "ticket" }));
  for (const name of ["flow_id", "channel", "occurred_at"]) {
    assert.equal(accepts({ ...fixture.signup, [name]: undefined }), false, name);
  }
  assert.ok(accepts({ ...fixture.signup, ...fixture.privilege }));
  for (const invalid of fixture.invalid) {
    assert.equal(accepts({ ...fixture.signup, ...invalid }), false);
  }

  const acceptsEvent = (value) => acceptsDocument(value, validEvent);
  const created = local.integration.event(contract.event, "registration", "app", 8);
  for (const invalid of fixture.invalid_created) {
    assert.equal(acceptsEvent({ ...created, ...invalid }), false);
  }
  assert.ok(acceptsEvent({ ...created, account_ref: "a".repeat(64) }));
  assert.equal(acceptsEvent({ ...created, account_ref: "email" }), false);
  for (const [type, source] of Object.entries(fixture.events)) {
    const event = { ...created, type, event_source: source, evidence_ref: "a".repeat(64) };
    assert.ok(acceptsEvent(event));
    assert.equal(acceptsEvent({ ...event, event_source: "delivery" }), false);
    assert.equal(acceptsEvent({ ...event, account_ref: "a".repeat(64) }), false);
    for (const required of [
      "assessment_id",
      "evidence_ref",
      "stream_ref",
      "event_source",
      "sdk_version",
    ]) {
      assert.equal(acceptsEvent({ ...event, [required]: undefined }), false);
    }
  }
  assert.throws(() =>
    local.network.extract(
      "10.1.0.1",
      "10.3.0.7",
      ["10.1.0.1", "10.2.0.1/24"],
      "x".repeat(32),
      "site",
    ),
  );
});

test("Authenticates sessions while keeping tabs independent and retries stable", async () => {
  const fixture = JSON.parse(
    readFileSync(new URL("./fixtures/sdk/registration-contract.json", import.meta.url)),
  );
  const key = "x".repeat(32);
  const form = local.registration.session(key, "site", "checkout", "web");
  const cookie = form.issue();
  const email = fixture.signup.email;
  const first = form.signup(cookie, email, "web", undefined, [
    ["open", 0],
    ["submit", 7200],
  ]);
  assert.equal(first.attempt_id, form.signup(cookie, email, "web").attempt_id);
  assert.notEqual(
    first.actor.session_ref,
    form.signup(form.issue(), email, "web").actor.session_ref,
  );
  assert.equal(first.registration.sequence_ref, fixture.sequence);
  assert.equal(JSON.stringify(first).includes(cookie), false);
  const next = form.privilege(first, "bonus", "grant1");
  assert.equal(next.registration.origin_attempt_id, first.attempt_id);
  assert.equal(next.attempt_id, form.privilege(first, "bonus", "grant1").attempt_id);
  assert.throws(() => local.registration.session(key, "site", "other", "web").identity(cookie));
  assert.throws(() => local.registration.session(key, "other", "checkout", "web").identity(cookie));
  assert.throws(() => form.identity(cookie + "0"));
  assert.throws(() =>
    form.signup(cookie, email, "web", undefined, [
      ["open", 100],
      ["submit", 99],
    ]),
  );
});
