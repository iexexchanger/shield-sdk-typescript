import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { Shield, riskBand, signalCatalog, isAssessmentInput } from "../dist/index.js";
const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/sdk/analysis-contract.json", import.meta.url), "utf8"),
);
const shield = Shield.connect({
  baseUrl: "https://shield.example/shield/s/" + "f".repeat(64),
  apiKey: "x".repeat(40),
  environment: "test",
});
test("only accepts the Shield service on a shared host", () => {
  for (const prefix of ["/s/", "/rates/s/", "/shield/../shield/s/"]) {
    assert.throws(() =>
      Shield.connect({
        baseUrl: "https://api.example" + prefix + "f".repeat(64),
        apiKey: "x".repeat(40),
      }),
    );
  }
});
test("request metadata and actual risk scale", async (t) => {
  const send = t.mock.method(globalThis, "fetch", async (_, init) => {
    assert.deepEqual(JSON.parse(init.body), fixture.request);
    return new Response(JSON.stringify(fixture.report), {
      headers: {
        "X-Shield-Contract": "1.0",
        "Content-Type": "application/json",
      },
    });
  });
  const result = await shield.checks.assess(fixture.request);
  assert.equal(
    send.mock.calls[0].arguments[0],
    "https://shield.example/shield/s/" + "f".repeat(64) + "/v1/assess",
  );
  assert.deepEqual(result, fixture.report);
  assert.ok(Object.isFrozen(result.checks[0]));
  assert.equal(send.mock.callCount(), 1);
  for (let i = 0; i <= 100; i++)
    assert.equal(riskBand(i, fixture.report.thresholds), "R" + Math.min(i, 6));
});
test("domain and level checks are separate and cannot contain site actions", async (t) => {
  const request = { ...fixture.request, email: { domain: "example.org" } };
  const policy = {
    source: "project",
    match: "allow",
    domain_allowed: true,
    level_allowed: false,
  };
  let domain_policy = policy;
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(JSON.stringify({ ...fixture.report, domain_policy }), {
        headers: {
          "X-Shield-Contract": "1.0",
          "Content-Type": "application/json",
        },
      }),
  );
  const result = await shield.checks.assess(request);
  assert.deepEqual(result.domain_policy, policy);
  for (const change of [
    { action: "allow" },
    { match: "deny" },
    { source: "rule" },
    { level_allowed: "yes" },
  ]) {
    domain_policy = { ...policy, ...change };
    await assert.rejects(shield.checks.assess(request), {
      message: "invalid_response",
    });
  }
});
test("invalid requests cannot reach the transport", async (t) => {
  const send = t.mock.method(globalThis, "fetch", () => {
    throw Error();
  });
  for (const input of [
    {},
    { label: "x" },
    { ...fixture.request, risk_settings: { levels: [] } },
    {
      ...fixture.request,
      risk_settings: {
        levels: [
          { name: "low", min: 0 },
          { name: "moderate", min: 30 },
          { name: "high", min: 70 },
        ],
      },
    },
    {
      ...fixture.request,
      risk_settings: { thresholds: [10], band_names: ["Low", "low"] },
    },
    { ...fixture.request, action: "signup" },
    { ...fixture.request, marks: ["x", "x"] },
    { ...fixture.request, risk_settings: { weights: { x: 0 } } },
    { ...fixture.request, risk_settings: { thresholds: [1, 1, 2, 3, 4, 5] } },
  ]) {
    await assert.rejects(shield.checks.assess(input), {
      message: "invalid_payload",
    });
  }
  assert.equal(send.mock.callCount(), 0);
});
test("inconsistent reports and incompatible versions are rejected", async (t) => {
  let payload, contract;
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(JSON.stringify(payload), {
        headers: {
          "X-Shield-Contract": contract,
          "Content-Type": "application/json",
        },
      }),
  );
  for (const change of [
    { label: "mismatch" },
    {
      domain_policy: {
        source: "project",
        match: "allow",
        domain_allowed: true,
        level_allowed: null,
      },
    },
    { risk_band: "R0" },
    { decision: "allow" },
    { applied_decision: "allow" },
    { checks: [{ ...fixture.report.checks[0], action: "send" }] },
    { thresholds_source: "system" },
    { risk_level: "high" },
    { risk_percent: 8 },
    { risk_band_name: "foo" },
    { levels: [] },
    {
      levels: [
        { name: "low", min: 0 },
        { name: "medium", min: 30 },
        { name: "severe", min: 70 },
      ],
    },
    { reasons: [] },
    { risk_score: 8 },
    { risk_score: 9, risk: { ...fixture.report.risk, behavior: 9 } },
    {
      assessment_status: "not_assessed",
      risk_score: null,
      risk: null,
      risk_band: null,
    },
    { assessment_status: "partial" },
    { marks: [] },
    {},
  ]) {
    payload = { ...fixture.report, ...change };
    contract = Object.keys(change).length ? "1.0" : "9.9";
    await assert.rejects(shield.checks.assess(fixture.request), {
      message: "invalid_response",
    });
  }
});
test("local mail features exclude original address", () => {
  const features = Shield.local().mail.features("demo@example.org", "s".repeat(48));
  assert.equal(features.domain, "example.org");
  assert.equal(JSON.stringify(features).includes("demo@"), false);
});

const usage = JSON.parse(
  readFileSync(new URL("./fixtures/sdk/usage-contract.json", import.meta.url), "utf8"),
);
test("usage refuses invalid dates and extra fields before dispatch", async (t) => {
  const send = t.mock.method(globalThis, "fetch", () => {
    throw Error();
  });
  for (const change of usage.invalid_queries) {
    await assert.rejects(shield.reports.usage({ ...usage.query, ...change }), {
      message: "invalid_payload",
    });
  }
  assert.equal(send.mock.callCount(), 0);
});
test("usage validates the snapshot even for HTTP 200", async (t) => {
  let body = usage.snapshot;
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(JSON.stringify(body), {
        headers: {
          "X-Shield-Contract": "1.0",
          "Content-Type": "application/json",
        },
      }),
  );
  const result = await shield.reports.usage(usage.query);
  assert.deepEqual(result, usage.snapshot);
  body = { ...usage.snapshot, balance: usage.project_balance };
  const project = await shield.reports.usage(usage.query);
  assert.deepEqual(project.balance, usage.project_balance);
  assert.ok(Object.isFrozen(project.balance.daily));
  for (const change of usage.invalid_periods) {
    const balance = structuredClone(usage.project_balance);
    for (const [key, patch] of Object.entries(change)) {
      balance[key] = patch === null ? null : { ...balance[key], ...patch };
    }
    body = { ...usage.snapshot, balance };
    await assert.rejects(shield.reports.usage(usage.query), {
      message: "invalid_response",
    });
  }
  for (const change of usage.invalid_snapshots) {
    body = { ...usage.snapshot, ...change };
    await assert.rejects(shield.reports.usage(usage.query), {
      message: "invalid_response",
    });
  }
  assert.ok(Object.isFrozen(result.balance));
});

test("a transient error reuses the captured request, including its key and risk settings", async (t) => {
  const input = structuredClone(fixture.request);
  const client = Shield.connect({
    baseUrl: "https://shield.example/shield/s/" + "f".repeat(64),
    apiKey: "x".repeat(40),
    environment: "test",
    maxRetries: 1,
  });
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_, init) => {
    requests.push({
      key: new Headers(init.headers).get("Idempotency-Key"),
      body: init.body,
    });
    if (requests.length === 1) {
      input.risk_settings.weights.automation = 100;
      return new Response('{"retryable":true}', { status: 503 });
    }
    return new Response(JSON.stringify(fixture.report), {
      headers: {
        "X-Shield-Contract": "1.0",
        "Content-Type": "application/json",
      },
    });
  });
  const report = await client.checks.assess(input, "same-request");
  assert.equal(report.risk_score, 7);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].key, "same-request");
  assert.deepEqual(requests[0], requests[1]);
  assert.deepEqual(JSON.parse(requests[1].body), fixture.request);
});

test("batch limits are enforced before reading rows or sending a request", async (t) => {
  const send = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("unexpected dispatch");
  });
  const items = Array(33).fill(fixture.request);
  let reads = 0;
  Object.defineProperty(items, 0, {
    get() {
      reads++;
      return fixture.request;
    },
  });
  for (const invalid of [
    items,
    [],
    [fixture.request, {}],
    [undefined],
    [{ ...fixture.request, domain: "other.example" }],
  ]) {
    await assert.rejects(shield.checks.batch(invalid, "many"), {
      message: "invalid_payload",
    });
  }
  assert.equal(reads, 0);
  assert.equal(send.mock.callCount(), 0);
});

test("batch binds language, status and number of receipts to each request", async (t) => {
  const job = { job_id: "job_" + "a".repeat(32), count: 1 };
  const headers = {
    "X-Shield-Contract": "1.0",
    "Content-Type": "application/json",
  };
  let status = 202;
  let reply = { ...job, language: "ru" };
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(JSON.stringify(reply), { status, headers }),
  );
  const items = [fixture.request];
  assert.deepEqual(await shield.checks.submitBatch(items, "many", "ru"), job);
  await assert.rejects(shield.checks.submitBatch(items, "many", "en"), {
    message: "invalid_response",
  });
  status = 200;
  await assert.rejects(shield.checks.submitBatch(items, "many", "ru"), {
    message: "invalid_response",
  });
  reply = { language: "en", reports: [fixture.report] };
  assert.deepEqual(await shield.checks.batch(items, "many"), reply.reports);
  reply.reports.push(fixture.report);
  await assert.rejects(shield.checks.batch([...items, ...items], "two"), {
    message: "invalid_response",
  });
});

test("large imports yield deterministic packets with backpressure", async () => {
  let reads = 0;
  async function* rows() {
    for (let i = 0; i < 3; i++) {
      reads++;
      yield fixture.request;
    }
  }
  const stream = shield.checks.batches(rows(), "customers", 2);
  const first = await stream.next();
  assert.equal(first.value.key, "stream_customers_0");
  assert.equal(first.value.items.length, 2);
  assert.equal(reads, 2);
  const second = await stream.next();
  assert.equal(second.value.key, "stream_customers_1");
  assert.equal(second.value.items.length, 1);
  assert.equal((await stream.next()).done, true);
  await assert.rejects(shield.checks.batches(rows(), "customers", 33).next(), {
    message: "invalid_payload",
  });
  assert.equal(reads, 3);
});

test("imports reject invalid identifiers and snapshot reused source objects", async () => {
  const row = { email: { domain: "first.example" } };
  function* rows() {
    yield row;
    row.email.domain = "next.example";
    yield row;
  }
  for (const invalid of ["", "_hidden", "a".repeat(53), "id\n"]) {
    await assert.rejects(shield.checks.batches(rows(), invalid).next(), {
      message: "invalid_payload",
    });
  }
  const packet = await shield.checks.batches(rows(), "a".repeat(52)).next();
  assert.deepEqual(
    packet.value.items.map((item) => item.email.domain),
    ["first.example", "next.example"],
  );
  await assert.rejects(shield.checks.batches([{}], "test").next(), {
    message: "invalid_payload",
  });
  assert.equal((await shield.checks.batches([], "test").next()).done, true);
});

test("accepts scoped identifiers and rejects conflicting mandatory restrictions", async (t) => {
  const request = {
    ...fixture.request,
    subject_ref: "a".repeat(64),
    network: { ip: "192.0.2.1", session_ref: "b".repeat(64) },
  };
  const network = {
    status: "unknown",
    connection_type: "unknown",
    vpn: null,
    proxy: null,
    hosting: null,
    tor: false,
    residential_proxy: null,
    reputation: { status: "unknown", abuse_score: null },
  };
  const report = {
    ...fixture.report,
    network,
    enforcement: { block_required: true, reasons: ["WINDOW_CLOSED"] },
  };
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(JSON.stringify(report), {
        headers: {
          "X-Shield-Contract": "1.0",
          "Content-Type": "application/json",
        },
      }),
  );
  assert.equal((await shield.checks.assess(request)).enforcement.block_required, true);
  report.enforcement.block_required = false;
  await assert.rejects(shield.checks.assess(request));
  report.enforcement.block_required = true;
  report.network.session_ref = request.network.session_ref;
  await assert.rejects(shield.checks.assess(request));
  await assert.rejects(shield.checks.assess({ ...request, subject_ref: "plain" }));
});

test("discover signals and narrow untrusted input before connecting", () => {
  assert.equal(signalCatalog.domain_denied.weight, 100);
  assert.ok(Object.isFrozen(signalCatalog.tor));
  assert.equal(isAssessmentInput({ network: { ip_ref: "a".repeat(64) } }), true);
  assert.equal(isAssessmentInput({ network: { ip: "192.0.2.1", ip_ref: "a".repeat(64) } }), false);
  assert.equal(
    isAssessmentInput({
      behavior: { automated: false },
      domain: "example.org",
    }),
    false,
  );
  assert.equal(isAssessmentInput({ behavior: { automated: false }, marks: ["aa", "aa"] }), false);
});
