import assert from "node:assert/strict";
import { test } from "node:test";
import { Shield, ShieldError } from "../dist/index.js";
import { contractResponse } from "./http-fixture.js";

const options = {
  apiKey: "test_" + "a".repeat(40),
  baseUrl: "https://service.example/s/" + "b".repeat(64),
  policyVersion: 4,
  mode: "enforce",
};

/**
 * Capture the operation that an application would submit and bind a short-lived reply
 * to its actual identifiers. Tests inspect the captured wire data only after fetch
 * returns, ensuring that a failing assertion cannot become a transport exception.
 */
function collect(t, status = 200, extraFields = {}) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, request) => {
    const body = JSON.parse(request.body);
    calls.push({ url, request, body });
    if (status !== 200) return contractResponse({ code: "forbidden" }, { status });
    return contractResponse({
      action: body.action,
      channel: body.channel,
      attempt_id: body.attempt_id,
      flow_id: body.flow_id,
      policy_version: body.policy_version,
      route_code: body.route_code,
      schema_version: body.schema_version,
      assessment_id: "assessment_1",
      step: body.step ?? "initial",
      mode: "enforce",
      risk_score: 0,
      risk: { email: 0, network: 0, behavior: 0, history: 0 },
      sdk_version: body.sdk_version,
      language: body.language ?? "en",
      message: "Done",
      categories: [],
      assessment_status: "complete",
      scale_version: "bands-1",
      risk_band: "R0",
      confidence: "high",
      decision: "allow",
      reason_codes: [],
      evaluated_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 300000).toISOString(),
      checks: [{ id: "input", status: "passed", reason: "ok", effect: "none", message: "Done" }],
      ...extraFields,
    });
  });
  return calls;
}

test("Email, IP and combined checks each submit exactly one assessment with the observed signals", async (t) => {
  const checks = Shield.connect(options).checks;
  const calls = collect(t);
  const email = "person@example.com";
  const ip = "2001:db8::5";
  for (const input of [{ email }, { ip }, { email, ip }]) {
    const report = await checks.screen(input);
    assert.equal(checks.permits(report), true);
    const { request, url, body } = calls.at(-1);
    assert.equal(url, options.baseUrl + "/v1/assess");
    assert.match(body.attempt_id, /^[a-f0-9]{32}$/);
    assert.equal(body.flow_id, body.attempt_id);
    assert.equal(body.attempt_id, report.attempt_id);
    assert.equal(request.headers["Idempotency-Key"], body.attempt_id);
    assert.deepEqual(body.actor, { type: "guest", session_ref: body.attempt_id });
    assert.equal(body.channel, "api");
    assert.equal(body.action, "auth.register");
    assert.deepEqual(body.email, input.email ? { address: email } : undefined);
    assert.deepEqual(body.network, input.ip ? { ip } : undefined);
    assert.ok(Number.isFinite(Date.parse(body.occurred_at)));
  }
  assert.equal(calls.length, 3);
  assert.equal(new Set(calls.map(({ body }) => body.attempt_id)).size, 3);
});

/**
 * The site may know the signup route before the visitor enters an address.
 * A later privilege check still needs the recipient from the account record.
 */
test("IP-only signup keeps the registration context across preparation and replay", async (t) => {
  const checks = Shield.connect(options).checks;
  const calls = collect(t);
  const registration = { stage: "signup", entry: "web" };
  const context = { route_code: "registration", schema_version: 1, registration };
  for (const ip of ["8.8.8.8", { ip_ref: "a".repeat(64) }]) {
    const prepared = checks.prepareScreen({ ...context, ip });
    await checks.assess(prepared, prepared.attempt_id);
    const { body } = calls.at(-1);
    assert.deepEqual(body.registration, registration);
    assert.deepEqual(body.network, typeof ip === "string" ? { ip } : ip);
    assert.equal(Object.hasOwn(body, "email"), false);
    await assert.rejects(
      checks.assess(
        {
          ...prepared,
          actor: { type: "user", user_ref: "b".repeat(64) },
          registration: {
            entry: "web",
            stage: "privilege",
            benefit: "trial",
            origin_attempt_id: "original",
          },
        },
        "privilege",
      ),
      /invalid_payload/,
    );
  }
  assert.equal(calls.length, 2);
});

/**
 * Restore saved assessments through the public submission path. A type assertion
 * or JSON decoding must never make a missing visitor or recipient acceptable.
 */
test("Checks restored subjects, action fields and continuation evidence before fetch", async (t) => {
  const checks = Shield.connect(options).checks;
  const calls = collect(t);
  const signup = checks.prepareScreen({ ip: "8.8.8.8" });
  const email = { address: "person@example.com" };
  for (const patch of [
    { network: undefined },
    { network: {} },
    { network: { asn_ref: "a".repeat(64) } },
    { network: { ip: "10.0.0.1/8" } },
    { network: { ip: "fe80::1%eth0" } },
    { network: { previous_ip_ref: "a".repeat(64) }, email },
    { network: { ip_ref: "a".repeat(64), previous_ip_ref: "a".repeat(64) } },
    { actor: undefined },
    { action: undefined },
    { exchange: { active_unpaid_count: 1 } },
    { action: "email.send" },
    { email: { domain: "example.com" } },
    { email: { ...email, generated_name_signal: "low" } },
    { email: { ...email, name_pattern: "mp2_" + "a".repeat(32) } },
    { step: "after_email", previous_assessment_id: "previous", email },
    { step: "after_review", previous_assessment_id: "previous" },
    { step: "after_review", approval_id: "approved" },
    { previous_assessment_id: "previous" },
    { approval_id: "approved" },
  ]) {
    await assert.rejects(checks.assess({ ...signup, ...patch }, "restore"), /invalid_payload/);
  }
  for (const value of ["8.8.8.8, 9.9.9.9", "fe80::1%lo0", "192.0.2.1:443"]) {
    await assert.rejects(checks.ip(value, "standalone"), /invalid_payload/);
  }
  assert.equal(calls.length, 0);
  await checks.assess(
    {
      ...signup,
      email: { ...email, verified: true },
      step: "after_email",
      previous_assessment_id: "previous",
    },
    "verified",
  );
  await checks.assess(
    {
      ...signup,
      step: "after_review",
      previous_assessment_id: "previous",
      approval_id: "approved",
    },
    "approved",
  );
  assert.equal(calls.length, 2);
});

/**
 * Standalone mailbox inspection has no ownership or rotation context.
 * Even explicit false must remain off the wire for this endpoint.
 */
test("Rejects assessment-only mailbox fields in inspections", async (t) => {
  const checks = Shield.connect(options).checks;
  const calls = collect(t);
  const email = { domain: "example.com", address_ref: "a".repeat(64) };
  for (const patch of [
    { verified: false },
    { verified: true },
    { previous_address_ref: "b".repeat(64) },
    { address: "person@example.com" },
  ]) {
    await assert.rejects(checks.email({ ...email, ...patch }, "inspect"), /invalid_payload/);
  }
  assert.equal(calls.length, 0);
});

test("Exchange screening sends only the observed signals before an order exists", async (t) => {
  const checks = Shield.connect(options).checks;
  const local = Shield.local().checks;
  const calls = collect(t);
  const email = "person@example.com";
  const ip = "8.8.4.4";
  for (const signals of [{ email }, { ip }, { email, ip }]) {
    const input = { action: "exchange.create", ...signals };
    const prepared = local.prepareScreen(input);
    assert.equal(Object.hasOwn(prepared, "exchange"), false);
    const report = await checks.screen(input);
    const { body } = calls.at(-1);
    assert.equal(report.action, "exchange.create");
    assert.equal(Object.hasOwn(body, "exchange"), false);
    assert.deepEqual(body.email, signals.email ? { address: email } : undefined);
    assert.deepEqual(body.network, signals.ip ? { ip } : undefined);
  }
  assert.equal(calls.length, 3);
});

test("Exchange replay preserves explicit business facts and rejects an absent subject", async (t) => {
  const checks = Shield.connect(options).checks;
  const calls = collect(t);
  const local = Shield.local();
  const secret = "p".repeat(32);
  const email = local.mail.features("person@example.com", secret);
  const ip = local.network.extract("8.8.4.4", null, [], secret, "site");
  const input = { action: "exchange.create", email, ip };
  const prepared = checks.prepareScreen(input);
  await checks.assess(prepared, prepared.attempt_id);
  assert.equal(Object.hasOwn(calls[0].body, "exchange"), false);
  assert.deepEqual(calls[0].body.email, email);
  assert.deepEqual(calls[0].body.network, ip);

  const exchange = { operation_ref: "order", active_unpaid_count: 0 };
  await checks.screen({ ...input, exchange });
  assert.deepEqual(calls[1].body.exchange, exchange);
  const context = { ...prepared };
  delete context.email;
  delete context.network;
  await checks.assess({ ...context, exchange }, "order_key");
  assert.deepEqual(calls[2].body.exchange, exchange);
  await checks.assess({ ...context, exchange: { unpaid_unavailable: true } }, "unavailable");
  for (const missing of [
    {},
    { email: { domain: "example.com" } },
    { network: {} },
    { exchange: {} },
    { exchange: { operation_ref: "order" } },
    { exchange: { unpaid_unavailable: false } },
  ]) {
    await assert.rejects(
      checks.assess({ ...context, ...missing }, "invalid_key"),
      (error) => error instanceof ShieldError && error.message === "invalid_payload",
    );
  }
  assert.equal(calls.length, 4);
});

test("Local pseudonyms and application context survive durable replay without exposing raw values", async (t) => {
  const client = Shield.connect(options);
  const calls = collect(t);
  const local = Shield.local();
  const secret = "s".repeat(32);
  const email = "person@example.com";
  const ip = "8.8.4.4";
  const input = {
    email: local.mail.features(email, secret),
    ip: local.network.extract(ip, null, [], secret, "site"),
    actor: { type: "customer", user_ref: "actor_1" },
    action: "email.send",
    occurred_at: new Date().toISOString(),
    channel: "web",
    attempt_id: "saved_1",
    flow_id: "saved_flow",
  };
  const attempt = local.checks.prepareScreen(input);
  assert.equal(calls.length, 0);
  const checks = client.checks;
  await checks.screen(input, "step_key", "ru");
  input.actor.user_ref = "another_user";
  input.email.domain = "another.example";
  await checks.assess(JSON.parse(JSON.stringify(attempt)), "step_key", "ru");
  assert.equal(calls.length, 2);
  const [{ request, body }, second] = calls;
  assert.equal(request.body, second.request.body);
  assert.equal(request.headers["Idempotency-Key"], "step_key");
  assert.equal(body.action, "email.send");
  assert.equal(body.attempt_id, "saved_1");
  assert.equal(body.channel, "web");
  assert.equal(body.flow_id, "saved_flow");
  assert.equal(body.occurred_at, input.occurred_at);
  assert.equal(body.actor.user_ref, "actor_1");
  assert.equal(body.language, "ru");
  assert.equal(body.network.ip_ref, input.ip.ip_ref);
  assert.equal(body.email.address_ref, input.email.address_ref);
  for (const privateValue of [email, ip, secret]) {
    assert.equal(request.body.includes(privateValue), false);
  }
});

test("Invalid signal combinations stop locally and never reach fetch", async (t) => {
  const checks = Shield.connect(options).checks;
  const calls = collect(t);
  for (const input of [
    null,
    {},
    { email: "" },
    { email: "no-domain" },
    { ip: "unknown" },
    { ip: "fe80::1%eth0" },
    { ip: {} },
    { ip: "8.8.8.8", actor: { type: "guest" } },
    { ip: { ip: "8.8.8.8", source: "local" } },
    { ip: { ip: "8.8.8.8", category: "mobile" } },
    { ip: { ip: "8.8.8.8", source_version: "v1" } },
    { ip: { ip: "8.8.8.8", tor: "detected", observed_at: new Date().toISOString() } },
    { ip: "8.8.8.8", network: { ip: "8.8.4.4" } },
    { ip: { ip: "8.8.8.8", ip_ref: "c".repeat(64) } },
    { email: { domain: "example.com" } },
    { email: { address: "a@example.com", address_ref: "test" } },
    { email: "a@example.com", password: "secret" },
    { ip: "8.8.8.8", action: "email.send" },
    { action: "exchange.create" },
    { action: "exchange.create", exchange: { operation_ref: "order" } },
    { action: "exchange.create", ip: "8.8.8.8", exchange: null },
    { action: "exchange.create", email: "a@example.com", registration: {} },
    {
      action: "exchange.create",
      email: "a@example.com",
      exchange: { active_unpaid_count: 0, unpaid_unavailable: true },
    },
    { ip: "8.8.8.8", action: "unknown" },
  ]) {
    await assert.rejects(
      checks.screen(input),
      (error) => error instanceof ShieldError && error.message === "invalid_payload",
    );
  }
  assert.equal(calls.length, 0);
});

test("A permission failure never changes representation or falls back to a new operation", async (t) => {
  const checks = Shield.connect({ ...options, maxRetries: 2 }).checks;
  const calls = collect(t, 403);
  await assert.rejects(checks.screen({ email: "person@example.com" }), ShieldError);
  assert.equal(calls.length, 1);
});

test("Preparing an attempt uses the connection's error language and rejects policy overrides", async (t) => {
  const checks = Shield.connect({ ...options, language: "ru" }).checks;
  const calls = collect(t);
  for (const extras of [
    { actor: {} },
    { domain: "other.example" },
    { policy_version: 10 },
    { language: "en" },
  ]) {
    assert.throws(
      () => checks.prepareScreen({ ip: "8.8.4.4", ...extras }),
      (error) =>
        error instanceof ShieldError &&
        error.message === "invalid_payload" &&
        error.language === "ru",
    );
  }
  await assert.rejects(
    checks.screen({ ip: "not_an_ip" }, undefined, "en"),
    (error) =>
      error instanceof ShieldError &&
      error.message === "invalid_payload" &&
      error.language === "en",
  );
  assert.equal(calls.length, 0);
});

test("Server-observed network evidence keeps its measurement time and attribution", () => {
  const checks = Shield.local().checks;
  const evidence = {
    ip: "8.8.8.8",
    source: "local",
    category: "mobile",
    observed_at: new Date().toISOString(),
    source_version: "directory_1",
  };
  const step = checks.prepareScreen({
    ip: evidence,
    actor: { type: "guest", session_ref: "my_session" },
  });
  assert.deepEqual(step.network, evidence);
  assert.equal(step.actor.session_ref, "my_session");
});

/**
 * Revisit the same response from two parts of the application. A formatter
 * that sorts explanations or rewrites an observation must never change the
 * decision or evidence seen by the handler committing the business action.
 */
test("Screen and assess freeze the complete receipt while leaving caller inputs editable", async (t) => {
  const checks = Shield.connect(options).checks;
  const input = {
    email: { address: "visitor@example.org" },
    actor: { type: "guest", session_ref: "guest_1" },
  };
  const prepared = checks.prepareScreen(input);
  const inputCopy = structuredClone(input);
  const preparedCopy = structuredClone(prepared);
  const evidence = {
    decision: "limit",
    retry_after_seconds: 45,
    reason_codes: ["ACTIVITY_LIMIT"],
    rule_trace: {
      group: "shadow",
      baseline: "limit",
      candidate: "review",
      determining: "ACTIVITY_LIMIT",
      entries: [{ signal: "ACTIVITY", status: "matched" }],
      counted: ["ACTIVITY"],
      excluded: [],
    },
    model: { version: "model_1", mode: "shadow", probability: 0.2, applied: false },
    infrastructure: { revision: "v1", status: "matched", network: "provider", rules: ["rule"] },
    mail_aliases: {
      version: "family-v2",
      variants_10m: 2,
      attempts_10m: 3,
      variants_24h: 4,
      status: "observed",
    },
    network_evidence: [
      {
        source: "local",
        category: "hosting",
        status: "detected",
        observed_at: new Date().toISOString(),
      },
    ],
    extension: { values: [{ included: true }] },
  };
  collect(t, 200, evidence);
  const [screened, replayed] = await Promise.all([
    checks.screen(input),
    checks.assess(prepared, prepared.attempt_id),
  ]);
  assert.notStrictEqual(screened.checks, replayed.checks);
  assert.notStrictEqual(screened.rule_trace.entries, replayed.rule_trace.entries);
  for (const value of [screened, replayed]) {
    assert.equal(checks.permits(value), false);
    const original = JSON.stringify(value);
    assert.equal(Object.isFrozen(value), true);
    assert.throws(() => {
      value.decision = "allow";
    }, TypeError);
    assert.throws(() => {
      value.mode = "shadow";
    }, TypeError);
    assert.throws(() => {
      value.risk.email = 42;
    }, TypeError);
    assert.throws(() => {
      value.reason_codes.length = 0;
    }, TypeError);
    assert.throws(() => {
      value.checks[0].status = "disabled";
    }, TypeError);
    assert.throws(() => {
      value.rule_trace.entries[0].signal = "OTHER";
    }, TypeError);
    assert.throws(() => {
      value.model.applied = true;
    }, TypeError);
    assert.throws(() => {
      value.infrastructure.rules.pop();
    }, TypeError);
    assert.throws(() => {
      value.mail_aliases.attempts_10m = 0;
    }, TypeError);
    assert.throws(() => {
      value.network_evidence.splice(0);
    }, TypeError);
    assert.throws(() => {
      delete value.extension.values[0].included;
    }, TypeError);
    assert.equal(JSON.stringify(value), original);
    assert.equal(checks.permits(value), false);
  }

  assert.deepEqual(input, inputCopy);
  assert.deepEqual(prepared, preparedCopy);
  input.email.address = "another@example.org";
  input.actor.session_ref = "guest_2";
  prepared.actor.session_ref = "guest_3";
  prepared.attempt_id = "other";
  evidence.rule_trace.entries[0].signal = "UPDATED";
  assert.equal(replayed.attempt_id, preparedCopy.attempt_id);
  assert.equal(replayed.rule_trace.entries[0].signal, "ACTIVITY");
});

/**
 * A standalone inspection can contain a series observation without a
 * registration attempt. Its schema still requires a coherent series and
 * a consumer cannot turn the inspection into a decision after delivery.
 */
test("Inspections validate optional series evidence independently of an assessment action", async (t) => {
  const checks = Shield.connect(options).checks;
  const series = {
    version: 1,
    status: "quiet",
    reason: "NO_SERIES",
    scope: "unknown",
    seconds: 0,
    attempts: 0,
    hosts: 0,
    single_hosts: 0,
    mailboxes: 0,
    networks: 0,
    created: 0,
    abuse: 0,
    good: 0,
    groups: 0,
  };
  const inspection = {
    check_id: "standalone",
    language: "en",
    message: "Checked",
    checked_at: new Date().toISOString(),
    policy_version: options.policyVersion,
    checks: [{ id: "input", status: "passed", reason: "ok", effect: "none", message: "Done" }],
    mail_wave: series,
  };
  t.mock.method(globalThis, "fetch", async () => contractResponse(inspection));
  const result = await checks.email({ domain: "example.org" }, "inspect_domain");
  assert.deepEqual(result, inspection);
  assert.throws(() => {
    result.decision = "allow";
  }, TypeError);
  assert.throws(() => {
    result.mail_wave.attempts = 3;
  }, TypeError);
  assert.throws(() => {
    result.checks[0].message = "Changed";
  }, TypeError);
  series.status = "confirmed";
  await assert.rejects(checks.email({ domain: "example.org" }, "other"), /invalid_response/);
  assert.equal(result.mail_wave.status, "quiet");
});

/**
 * The events endpoint shares the command response boundary. Receiving
 * an acknowledgment must leave the producer's draft available for reuse.
 */
test("Event acknowledgments preserve their verified identifier after publication", async (t) => {
  const site = Shield.connect(options);
  const event = {
    type: "account.created",
    event_id: "created",
    attempt_id: "attempt",
    flow_id: "flow",
    policy_version: options.policyVersion,
    occurred_at: new Date().toISOString(),
    action: "auth.register",
  };
  t.mock.method(globalThis, "fetch", async () =>
    contractResponse(
      {
        event_id: event.event_id,
        code: "event_accepted",
        message: "Accepted",
        language: "en",
      },
      { status: 202 },
    ),
  );
  const receipt = await site.events.send(event, "created");
  event.event_id = "next";
  assert.equal(receipt.event_id, "created");
  assert.throws(() => {
    receipt.event_id = "other";
  }, TypeError);
});
