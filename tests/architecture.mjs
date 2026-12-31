import { test } from "node:test";
import assert from "node:assert/strict";
import { Shield, ShieldError } from "../dist/index.js";
import { resolveConnection } from "../dist/core/configuration/settings.js";
import { endpoints } from "../dist/core/protocol/endpoints.js";
import { diagnosticsWindow } from "./diagnostics-fixture.js";
import { contractResponse } from "./http-fixture.js";

/**
 * Use a reserved hostname for both tenants. Fake credentials let the tests
 * inspect the outgoing headers without any access to a real Shield site.
 */
const credentials = {
  baseUrl: "https://primary.example/s/" + "a".repeat(64),
  apiKey: "primary_" + "a".repeat(40),
};

/**
 * Check the capability boundary as a JavaScript consumer. Type declarations
 * cannot prevent runtime reassignment or accidental shared module state.
 */
test("Offline and connected resources have immutable, independent bindings", () => {
  assert.deepEqual(Object.keys(Shield).sort(), ["connect", "fromEnvironment", "local"]);
  assert.ok(Object.isFrozen(Shield));
  for (const create of [Shield.local, () => Shield.connect(credentials)]) {
    const first = create();
    const second = create();
    assert.ok(Object.isFrozen(first));
    for (const [name, resource] of Object.entries(first)) {
      assert.notEqual(resource, second[name], name);
      assert.ok(Object.isFrozen(resource), name);
    }
  }
  const local = Shield.local();
  for (const name of ["events", "exports"]) {
    assert.equal(name in local, false);
  }
  assert.equal("policy" in local.mail, false);
  assert.equal("screen" in local.checks, false);
  assert.equal("publish" in local.diagnostics, false);
  assert.equal("pages" in local.reports, false);
  const { prepareScreen } = local.checks;
  const ip = "2001:db8::11";
  assert.deepEqual(prepareScreen({ ip }).network, { ip });
});

/**
 * A missing option selects the documented default. Explicit invalid values
 * must fail before a request can be bound to a different environment or mode.
 */
test("Only omitted connection settings select the initial live policy", () => {
  const settings = resolveConnection(credentials);
  assert.deepEqual(settings.retry, { deadlineMs: 3000, maxRetries: 0 });
  assert.deepEqual(settings.project, { mode: "enforce", policyVersion: 1 });
  assert.equal(settings.credentials.environment, "live");
  for (const key of ["mode", "policyVersion", "environment", "maxRetries", "deadlineMs"]) {
    assert.throws(() => Shield.connect({ ...credentials, [key]: null }), /invalid_configuration/);
  }
});

/**
 * The same attempt key may exist at two unrelated sites. Resolve the second
 * request first and check that each detached operation observes only its own
 * transport credentials, language, timeout and policy revision.
 */
test("Independent sites retain their settings across overlapping detached checks", async (t) => {
  const other = {
    baseUrl: "https://secondary.example/s/" + "b".repeat(64),
    apiKey: "secondary_" + "b".repeat(40),
    policyVersion: 9,
    environment: "test",
    mode: "shadow",
    language: "ru",
  };
  const options = { ...credentials };
  const { screen: primary } = Shield.connect(options).checks;
  Object.assign(options, other);
  const { screen: secondary } = Shield.connect(options).checks;
  const pending = [];
  t.mock.method(
    globalThis,
    "fetch",
    (url, request) =>
      new Promise((resolve) => {
        pending.push({ url, request, resolve });
      }),
  );

  const key = "same_attempt";
  const first = primary({ ip: "8.8.8.8" }, key);
  const last = secondary({ email: "visitor@example.org" }, key);
  assert.equal(pending.length, 2);
  assert.notEqual(pending[0].request.signal, pending[1].request.signal);
  for (const [index, site] of [credentials, other].entries()) {
    const { url, request } = pending[index];
    const { headers } = request;
    const body = JSON.parse(request.body);
    assert.equal(url, site.baseUrl + "/v1/assess");
    assert.equal(headers.Authorization, "Bearer " + site.apiKey);
    assert.equal(headers["X-Shield-Environment"], site.environment ?? "live");
    assert.equal(headers["Accept-Language"], site.language ?? "en");
    assert.equal(headers["Idempotency-Key"], key);
    assert.equal(body.policy_version, site.policyVersion ?? 1);
    assert.equal(body.sdk_version, "ts_1_0_0");
  }
  pending[1].resolve(contractResponse({}, { status: 403 }));
  await assert.rejects(last, { language: "ru", status: 403 });
  pending[0].resolve(contractResponse({ retryable: true }, { status: 503 }));
  await assert.rejects(first, { language: "en", status: 503, retryable: true });
  assert.equal(pending.length, 2);
});

/**
 * Enumerate real application calls independently of the generated protocol.
 * A valid denial should pass through the shared error decoder on every path.
 * Missing routes, a duplicated endpoint or a local rejection fail this test.
 */
test("Every OpenAPI operation can be reached through its named resource", async (t) => {
  const { checks, events, diagnostics, mail, reports, exports } = Shield.connect(credentials);
  const period = { from: "2026-09-01T00:00:00Z", to: "2026-09-02T00:00:00Z" };
  const job = "c".repeat(64);
  const policy = {
    node_ref: "sender",
    version: 1,
    expires_at: new Date(Date.now() + 120000).toISOString(),
    enabled: true,
    paused_providers: [],
  };
  const calls = {
    assess: () => checks.screen({ ip: "8.8.8.8" }),
    "email/check": () => checks.email({ domain: "example.org" }, "mailbox"),
    "ip/check": () => checks.ip("8.8.8.8", "address"),
    events: () =>
      events.send(
        {
          event_id: "delivery",
          action: "auth.register",
          type: "account.created",
          attempt_id: "attempt",
          flow_id: "signup",
          occurred_at: new Date().toISOString(),
          policy_version: 1,
        },
        "delivery",
      ),
    diagnostics: () => diagnostics.publish(diagnosticsWindow().data),
    "mail/policy": () => mail.policy(policy.node_ref, "policy"),
    "mail/policy/ack": () => mail.acknowledge(policy, "ack"),
    "reports/catalog": () => reports.catalog(),
    "reports/summary": () => reports.summary(period),
    "reports/timeseries": () => reports.timeseries(period),
    "reports/breakdown": () => reports.breakdown(period),
    "reports/attempts": () => reports.attempts(period),
    "reports/assessment": () => reports.assessment("assessment"),
    "reports/campaigns": () => reports.campaigns(period),
    "reports/campaign": () => reports.campaign("campaign"),
    "reports/registrations": () => reports.registrations(period),
    "reports/mail": () => reports.mail(period),
    "reports/network": () => reports.network(period),
    "reports/exchange": () => reports.exchange(period),
    "reports/coverage": () => reports.coverage(period),
    "reports/effectiveness": () => reports.effectiveness(period),
    "reports/usage": () => reports.usage(period),
    "reports/changes": () => reports.changes(),
    "reports/exports/create": () => exports.create("summary", period, "csv", "create"),
    "reports/exports/status": () => exports.status(job),
    "reports/exports/download": () => exports.download(job),
    "reports/exports/cancel": () => exports.cancel(job, "cancel"),
  };
  assert.deepEqual(Object.keys(calls).sort(), Object.keys(endpoints).sort());
  const sender = t.mock.method(globalThis, "fetch", async () =>
    contractResponse({ code: "forbidden" }, { status: 403 }),
  );
  for (const [path, submit] of Object.entries(calls)) {
    await assert.rejects(
      submit(),
      (error) => error instanceof ShieldError && error.status === 403,
      path,
    );
    const [url, request] = sender.mock.calls.at(-1).arguments;
    assert.equal(url, credentials.baseUrl + "/v1/" + path);
    assert.equal(request.redirect, "manual");
    assert.equal(request.method, "POST");
    assert.ok(request.headers["Idempotency-Key"]);
  }
  assert.equal(sender.mock.callCount(), 27);
});
