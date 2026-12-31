import { acceptsDocument } from "../dist/core/protocol/input.js";
import { validAssessment } from "../dist/modules/checks/validation.js";
import { contractResponse } from "./http-fixture.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Shield, ShieldError } from "../dist/index.js";

const local = Shield.local();

/*
 * In-memory responses isolate the retry policy. A transient failure must never change the
 * request body or forward credentials to another destination.
 */
test("Bounds retries and preserves immutable event bytes", async (t) => {
  const client = Shield.connect({
    baseUrl: "https://api.example/s/" + "f".repeat(64),
    domain: "mail.example",
    environment: "test",
    mode: "enforce",
    apiKey: "a".repeat(48),
    policyVersion: 1,
    maxRetries: 2,
    deadlineMs: 1000,
  });

  for (const [status, retryable, hint, expected] of [
    [503, true, null, 2],
    [503, false, null, 1],
    [429, true, "0", 2],
    [409, true, null, 1],
    [429, false, null, 1],
    [503, true, "3600", 1],
    [307, false, null, 1],
  ]) {
    const requests = [];
    const mock = t.mock.method(globalThis, "fetch", async (url, request) => {
      requests.push(request);
      if (requests.length === 1) {
        const headers = hint === null ? {} : { "Retry-After": hint };
        return contractResponse(
          { retryable, title: "PRIVATE", message: "PRIVATE" },
          { status, headers },
        );
      }
      return contractResponse(
        { code: "event_accepted", event_id: "demo", language: "ru", message: "Событие принято." },
        { status: 202 },
      );
    });

    const result = client.events.send({ event_id: "demo" }, "operation_1", "ru");
    if (expected === 1) {
      await assert.rejects(
        result,
        (error) =>
          error instanceof ShieldError &&
          error.status === status &&
          error.message === "request_failed" &&
          /[а-я]/iu.test(error.userMessage) &&
          !error.userMessage.includes("PRIVATE"),
      );
    } else {
      const receipt = await result;
      assert.equal(receipt.language, "ru");
      assert.equal(receipt.message, "Событие принято.");
    }
    assert.equal(requests.length, expected);
    for (const request of requests) {
      assert.equal(request.headers["Idempotency-Key"], "operation_1");
      assert.equal(request.headers["Accept-Language"], "ru");
      assert.equal(JSON.parse(request.body).language, "ru");
      assert.equal(request.body, requests[0].body);
      assert.equal(request.redirect, "manual");
    }
    mock.mock.restore();
  }
});

/*
 * Only a verified receipt resolves a delivery with an unknown outcome.
 * A retry can be refused before the service looks up the original key.
 * Its status and backoff still matter when scheduling reconciliation.
 */
test("Preserves a pending operation when a retry fails before confirmation", async (t) => {
  const site = Shield.connect({
    baseUrl: "https://api.example/s/" + "f".repeat(64),
    apiKey: "a".repeat(48),
    maxRetries: 1,
  });
  const pending = { code: "commit_unknown", retryable: true };
  for (const [first, status, code] of [
    [null, 503, "busy"],
    [pending, 429, "rate_limited"],
    [pending, 403, "forbidden"],
  ]) {
    const transmissions = [];
    const fetch = t.mock.method(globalThis, "fetch", async (_url, request) => {
      transmissions.push(request);
      if (transmissions.length === 1) {
        return first === null
          ? new Response(null, { status: 504 })
          : contractResponse(first, { status: 503 });
      }
      const headers = status === 429 ? { "Retry-After": "4" } : {};
      return contractResponse({ code, retryable: status !== 403 }, { status, headers });
    });

    await assert.rejects(site.checks.screen({ ip: "1.1.1.1" }), (error) => {
      assert.ok(error instanceof ShieldError);
      assert.equal(error.status, status);
      assert.equal(error.retryAfterMs, status === 429 ? 4000 : 0);
      assert.equal(error.recoveryAction("defer"), "reconcile");
      return true;
    });
    assert.equal(transmissions.length, 2);
    assert.equal(transmissions[0].body, transmissions[1].body);
    assert.equal(
      transmissions[0].headers["Idempotency-Key"],
      transmissions[1].headers["Idempotency-Key"],
    );
    fetch.mock.restore();
  }
});

/*
 * A gateway may attach a different kind of object to its error code.
 * Do not consume the remaining attempts based on a malformed instruction.
 */
test("Rejects malformed failure codes before scheduling another send", async (t) => {
  const site = Shield.connect({
    baseUrl: "https://api.example/s/" + "f".repeat(64),
    apiKey: "a".repeat(48),
    maxRetries: 1,
  });
  for (const code of [null, ["busy"]]) {
    const fetch = t.mock.method(globalThis, "fetch", async () =>
      contractResponse({ code, retryable: true }, { status: 503 }),
    );
    await assert.rejects(site.checks.ip("1.1.1.1", "step_1"), {
      message: "invalid_response",
      retryable: false,
      status: 503,
    });
    assert.equal(fetch.mock.callCount(), 1);
    fetch.mock.restore();
  }
});

/*
 * The time budget cannot cover the requested delay, so no retry is permitted. Only
 * confirmed monthly quota exhaustion can pause the whole project.
 */
test("Distinguishes Shield limits from intermediary throttling on live connections", async (t) => {
  const baseUrl = "https://api.iexexchanger.com/s/" + "b".repeat(64);
  const client = Shield.connect({
    baseUrl,
    apiKey: "a".repeat(48),
    policyVersion: 1,
    mode: "enforce",
    maxRetries: 1,
    deadlineMs: 300,
    language: "ru",
  });
  const temporary = { retryable: true };
  const quota = { code: "quota_exhausted" };
  for (const [problem, wait, retry, delay, exhausted] of [
    [{ code: "rate_limited", ...temporary }, null, true, 60_000, false],
    [{ code: "capacity_exceeded", ...temporary }, null, true, 1_000, false],
    [{ code: "capacity_exceeded", ...temporary }, "5", true, 5_000, false],
    [temporary, "42", true, 42_000, false],
    [temporary, null, false, 0, false],
    [{ code: "unknown", ...temporary }, "1", false, 0, false],
    [{ status: 503, code: "rate_limited", ...temporary }, "1", false, 0, false],
    [{ ...quota, retryable: false }, null, false, 0, true],
    [{ ...quota, ...temporary }, null, false, 0, false],
    [quota, null, false, 0, false],
  ]) {
    const headers = wait === null ? {} : { "Retry-After": wait };
    const sender = t.mock.method(globalThis, "fetch", async () =>
      contractResponse(problem, { status: 429, headers }),
    );
    await assert.rejects(client.events.send({ event_id: "demo" }, "operation_429"), (error) => {
      assert.ok(error instanceof ShieldError);
      assert.equal(error.status, 429);
      assert.equal(error.retryable, retry);
      assert.equal(error.retryAfterMs, delay);
      assert.equal(error.quotaExhausted(), exhausted);
      assert.equal(error.userMessage.includes("квоту"), exhausted);
      return true;
    });
    assert.equal(sender.mock.callCount(), 1);
    const [url, request] = sender.mock.calls[0].arguments;
    assert.equal(url, baseUrl + "/v1/events");
    assert.equal(request.headers["X-Shield-Environment"], "live");
    sender.mock.restore();
  }
});

/*
 * Concurrent calls share a client. A one-off language override must not change the
 * response language of another request.
 */
test("Localizes calls independently and protects error details", async (t) => {
  const config = {
    baseUrl: "https://api.example/s/" + "f".repeat(64),
    domain: "mail.example",
    environment: "test",
    mode: "enforce",
    apiKey: "a".repeat(48),
    policyVersion: 1,
  };
  const client = Shield.connect({ ...config, language: "ru" });
  const english = Shield.connect(config);
  assert.throws(() => Shield.connect({ ...config, language: "fr" }), ShieldError);
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_, request) => {
    requests.push([request.headers["Accept-Language"], JSON.parse(request.body).language]);
    const check = { id: "test", reason: "test", status: "passed", effect: "none" };
    const reply = {
      check_id: "1",
      checked_at: new Date().toISOString(),
      policy_version: 1,
      checks: [check],
    };
    switch (request.headers["Idempotency-Key"]) {
      case "missing_translation":
        return contractResponse(reply);
      case "broken":
        return contractResponse({ ...reply, language: "ru", message: "" });
      case "wrong":
        return contractResponse({ ...reply, language: "en", message: "Done" });
      case "network":
        throw new Error("PRIVATE");
      default: {
        const language = request.headers["Accept-Language"];
        const message = language === "ru" ? "Готово" : "Done";
        return contractResponse({ ...reply, language, message, checks: [{ ...check, message }] });
      }
    }
  });
  const [ip, mail] = await Promise.all([
    client.checks.ip("192.0.2.7", "ip"),
    client.checks.email({ domain: "example.com" }, "email", "en"),
  ]);
  await assert.rejects(english.checks.ip("192.0.2.7", "missing_translation"), /invalid_response/);
  assert.deepEqual(requests, [
    ["ru", "ru"],
    ["en", "en"],
    ["en", undefined],
  ]);
  assert.equal(ip.message, "Готово");
  assert.equal(mail.checks[0].message, "Done");
  for (const key of ["broken", "wrong", "network"]) {
    await assert.rejects(
      client.checks.ip("192.0.2.7", key),
      (error) =>
        error instanceof ShieldError &&
        error.language === "ru" &&
        error.message === (key === "network" ? "transport_failed" : "invalid_response") &&
        !error.userMessage.includes("PRIVATE") &&
        /[а-я]/iu.test(error.userMessage),
    );
  }
  await assert.rejects(
    english.checks.ip("192.0.2.7", "network"),
    (error) => error.userMessage === "Could not reach the verification service.",
  );
  await assert.rejects(client.checks.ip("192.0.2.7", "x", "de"), ShieldError);
  await assert.rejects(
    client.events.send({ bad: 1n }, "x"),
    (error) => error.message === "invalid_payload",
  );
});

/*
 * A transport exception cannot extend the time budget or leak into diagnostics. Include a
 * separate response arriving after the deadline.
 */
test("Bounds response streams, timestamps, identifiers and retry delays", async (t) => {
  const client = Shield.connect({
    baseUrl: "https://api.example/s/" + "f".repeat(64),
    domain: "mail.example",
    environment: "test",
    mode: "enforce",
    apiKey: "a".repeat(48),
    policyVersion: 1,
    maxRetries: 1,
    deadlineMs: 100,
  });
  const check = { id: "test", status: "passed", reason: "ok", effect: "none", message: "Done" };
  const valid = {
    check_id: "id",
    language: "en",
    message: "Done",
    checked_at: "2024-02-29T01:02:03.123456789Z",
    policy_version: 1,
    checks: [check],
  };
  let calls = 0;
  const responses = [
    () => contractResponse({ ...valid, checked_at: "2025-02-29T00:00:00Z" }),
    () => contractResponse({ ...valid, check_id: " " }),
    () => contractResponse({ ...valid, checks: [{ ...check, status: "new_status" }] }),
    () => contractResponse({ ...valid, checks: [{ ...check, observed: -1 }] }),
    () => new Response("x".repeat(1048577)),
    () => new Response("PRIVATE", { status: 503, headers: { "Retry-After": "-1" } }),
    () => new Response("PRIVATE", { status: 503, headers: { "Retry-After": "60" } }),
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 125));
      return contractResponse(valid);
    },
    () =>
      contractResponse(
        { code: "event_accepted", language: "en", message: "Done" },
        { status: 202 },
      ),
    () => contractResponse(valid),
  ];
  t.mock.method(globalThis, "fetch", async () => responses[calls++]());
  for (let i = 0; i < 7; i++) {
    await assert.rejects(
      client.checks.ip("192.0.2.7", "test"),
      (e) =>
        e instanceof ShieldError &&
        e.message === "invalid_response" &&
        !e.userMessage.includes("PRIVATE"),
    );
    assert.equal(calls, i + 1);
  }
  await assert.rejects(
    client.checks.ip("192.0.2.7", "test"),
    (e) => e.message === "deadline_exceeded",
  );
  await assert.rejects(client.events.send({}, "test"), (e) => e.message === "invalid_ack");
  assert.equal((await client.checks.ip("192.0.2.7", "test")).check_id, "id");
  for (const domain of [
    "mai\u034fl.example",
    "mai\ufe0fl.example",
    "mai\u{e0100}l.example",
    "@".repeat(5000),
  ]) {
    assert.throws(() => local.mail.features("name@" + domain, "a".repeat(48)), ShieldError);
  }
});

/*
 * Match the PHP request boundary by rejecting unexpected form properties before fetch. An
 * inconsistent report must also prevent admission.
 */
test("Protects inputs and rejects malformed analytics or ambiguous JSON", async (t) => {
  const token = "s".repeat(64);
  const client = Shield.connect({
    baseUrl: "https://api.example/s/" + "f".repeat(64),
    domain: "mail.example",
    environment: "test",
    mode: "enforce",
    apiKey: token,
    policyVersion: 1,
  });
  assert.ok(!JSON.stringify(client).includes(token));
  const identity = { attempt_id: "demo", flow_id: "flow", channel: "web", action: "auth.register" };
  const input = {
    ...identity,
    occurred_at: new Date().toISOString(),
    actor: { type: "guest", session_ref: "visitor" },
    email: { domain: "mail.example", address_ref: "recipient" },
  };
  const check = { id: "test", status: "passed", reason: "ok", effect: "none", message: "Done" };
  const base = {
    ...identity,
    policy_version: 1,
    assessment_id: "test",
    step: "initial",
    mode: "enforce",
    risk_score: 0,
    risk: { email: 0, network: 0, behavior: 0, history: 0 },
    sdk_version: "ts_1_0_0",
    language: "en",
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
    checks: [check],
    message_extra: 'Текст "decision": "block" и {}',
  };
  /*
   * Use the same boundary cases as the PHP suite. This protects language parity without
   * depending on the availability of a remote service.
   */
  const file = new URL("./fixtures/sdk/risk-contract.json", import.meta.url);
  const vectors = JSON.parse(readFileSync(file, "utf8"));
  const raw = JSON.stringify(base);
  const invalid = [
    '{"deci\\u0073ion":"block",' + raw.slice(1),
    raw.replace('"reason_codes":[]', '"reason_codes":{}'),
    raw.replace('"passed"', '"missing","status":"passed"'),
    ...[
      ...vectors.invalid,
      { sdk_version: "other_client" },
      { checks: [{ ...check, confidence: "unknown" }] },
      { decision: "limit" },
      { retry_after_seconds: 2 },
      { campaign_truncated: "false" },
      { model: { applied: false } },
      { campaign_reasons: "REGISTRATION_CORROBORATED" },
      { campaign_reasons: ["REGISTRATION_CORROBORATED", null] },
      { campaign_reasons: { 0: "REGISTRATION_CORROBORATED" } },
      { network_evidence: [false] },
      { network_evidence: { 0: false } },
      {
        network_evidence: [
          {
            source: "local",
            category: "hosting",
            status: "detected",
            observed_at: "2026-12-01T12:00:00Z",
            address: "192.0.2.1",
          },
        ],
      },
      { checks: [{ ...check, suggested_domain: [] }] },
      { expires_at: new Date(Date.now() + 90000000).toISOString() },
      { evaluated_at: new Date(Date.now() + 120000).toISOString() },
    ].map((fields) => JSON.stringify({ ...base, ...fields })),
  ];
  let calls = 0;
  const valid = vectors.valid.map((fields) =>
    JSON.stringify({ ...base, ...fields, risk_band: local.checks.riskBand(fields.risk_score) }),
  );
  const responses = [...invalid, raw, ...valid];
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(responses[calls++], {
        headers: { "X-Shield-Contract": "2.0", "Content-Type": "application/json" },
      }),
  );
  for (const extra of [
    { password: "PRIVATE" },
    { actor: { secret: "PRIVATE" } },
    { flow_id: "x".repeat(65536) },
  ]) {
    await assert.rejects(
      client.checks.assess({ ...input, ...extra }, "demo"),
      (e) => e.message === "invalid_payload",
    );
  }
  for (const behavior of vectors.bad_behavior) {
    await assert.rejects(
      client.checks.assess({ ...input, behavior }, "demo"),
      (e) => e.message === "invalid_payload",
    );
  }
  assert.equal(calls, 0);
  for (const _ of invalid) {
    await assert.rejects(
      client.checks.assess(input, "demo"),
      (e) => e.message === "invalid_response" && !e.retryable,
    );
  }
  assert.equal((await client.checks.assess(input, "demo")).decision, "allow");
  const refs = local.network.extract("192.0.2.5", null, [], "z".repeat(32), "demo", {
    country: "fr",
  });
  assert.equal(refs.country_ref, vectors.country_ref);
  assert.equal(Object.hasOwn(refs, "country"), false);
  const network = { ...refs, source: "local", observed_at: new Date().toISOString() };
  for (const patch of vectors.valid) {
    const report = await client.checks.assess(
      { ...input, behavior: vectors.behavior, network },
      "demo",
    );
    assert.equal(report.risk_score, patch.risk_score);
    assert.equal(report.risk_band, patch.risk_band);
    assert.deepEqual(report.risk, patch.risk);
  }
});

/*
 * An empty 503 gateway response may permit a retry after the requested delay. Monthly
 * exhaustion and temporary throttling must lead to different recovery decisions.
 */
test("Handles empty gateway responses and quota recovery hints", async (t) => {
  const client = Shield.connect({
    baseUrl: "https://api.example/s/" + "f".repeat(64),
    domain: "mail.example",
    environment: "test",
    mode: "enforce",
    apiKey: "a".repeat(48),
    policyVersion: 1,
  });
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 503, headers: { "Retry-After": "30" } }),
  );
  await assert.rejects(
    client.events.send({ event_id: "demo" }, "test"),
    (error) => error.retryable && error.retryAfterMs === 30000,
  );
  const paused = new ShieldError("request_failed", 429, true, 0, "ru");
  const exhausted = new ShieldError("request_failed", 429, false, 0, "ru");
  assert.notEqual(paused.userMessage, exhausted.userMessage);
});

/*
 * Unicode and already encoded IDN inputs must produce the same profile. Compare all
 * derived features, including the family reference and local-part pattern.
 */
test("Matches PHP handling of IDNA and invisible characters", () => {
  const salt = "x".repeat(48);
  const file = new URL("./fixtures/sdk/mail-contract.json", import.meta.url);
  const vectors = JSON.parse(readFileSync(file, "utf8"));
  const invalid = [...vectors.invalid];
  for (const symbol of vectors.invisible) {
    invalid.push("ma" + symbol + "il@example.test", "mail@ex" + symbol + "ample.test");
  }
  for (const [index, address] of invalid.entries()) {
    assert.throws(
      () => local.mail.features(address, salt),
      (error) => error instanceof ShieldError && !error.message.includes(address),
      "Accepted invalid address in vector " + index,
    );
  }
  for (const address of vectors.smtpUtf8) {
    assert.doesNotThrow(() => local.mail.features(address, salt, true));
  }
  for (const [address, domain] of vectors.valid) {
    const features = local.mail.features(address, salt, false);
    assert.equal(features.domain, domain);
    assert.deepEqual(features, local.mail.features("mail@" + domain, salt, false));
  }
});

test("Matches PHP thresholds for exchange route pressure", async () => {
  const vectors = JSON.parse(
    readFileSync(new URL("./fixtures/sdk/reserve-contract.json", import.meta.url), "utf8"),
  );
  for (const [group, expected] of [
    ["valid", true],
    ["invalid", false],
  ]) {
    for (const update of vectors[group]) {
      const pressure = { ...vectors.sample, ...update };
      assert.equal(acceptsDocument({ exchange: { pressure } }, validAssessment), expected);
    }
  }
});

test("Avoids disclosing account existence during public mail intake", async () => {
  for (const language of ["ru", "en"]) {
    for (const purpose of ["register", "reset", "change", "exchange", "support"]) {
      for (const recipient of ["first", "second"]) {
        const result = await local.mail.accept(
          recipient + "@mail.example",
          "s".repeat(32),
          purpose,
          recipient,
          "order",
          async (request) => {
            assert.ok(!JSON.stringify(request).includes("@"));
            assert.match(request.family_v2_ref, /^[a-f0-9]{64}$/);
            return recipient === "first";
          },
          language,
        );
        assert.deepEqual(result, local.mail.receipt(language));
      }
    }
  }
});

test("Validates observations, pilot decisions and account age", async () => {
  const { validDetails } = await import("../dist/modules/checks/evidence.js");
  const vectors = JSON.parse(
    readFileSync(new URL("./fixtures/sdk/observation-contract.json", import.meta.url), "utf8"),
  );
  for (const [group, expected] of [
    ["valid", true],
    ["invalid", false],
  ]) {
    for (const fields of vectors[group]) {
      assert.equal(validDetails(fields), expected);
    }
  }
  for (const age of [0, 36500, 36501, -1, "1", true]) {
    const expected = Number.isInteger(age) && age >= 0 && age <= 36500;
    const body = {
      actor: { type: "user", user_ref: "known_account", account_age_days: age },
    };
    assert.equal(acceptsDocument(body, validAssessment), expected);
  }
});

test("Checks references and counter types before transmission", async () => {
  const fields = JSON.parse(
    readFileSync(new URL("./fixtures/sdk/input-contract.json", import.meta.url), "utf8"),
  );
  for (const [group, expected] of [
    ["valid", true],
    ["invalid", false],
  ]) {
    for (const value of fields[group]) {
      assert.equal(acceptsDocument(value, validAssessment), expected);
    }
  }
});

test("Uses the same configuration and event snapshots it validated", async (t) => {
  let reads = 0;
  const settings = {
    get baseUrl() {
      reads++;
      return reads === 1 ? "https://api.example/s/" + "f".repeat(64) : "https://changed.example";
    },
    apiKey: "s".repeat(48),
    domain: "mail.example",
    environment: "test",
    policyVersion: 1,
    mode: "enforce",
  };
  const client = Shield.connect(settings);
  let eventReads = 0;
  const input = {
    get event_id() {
      eventReads++;
      return eventReads === 1 ? "original" : "changed";
    },
  };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, request) => {
    const { event_id } = JSON.parse(request.body);
    calls.push([url, event_id]);
    return contractResponse(
      { event_id, code: "event_accepted", language: "en", message: "Done" },
      { status: 202 },
    );
  });
  await client.events.send(input, "test");
  assert.deepEqual(calls, [["https://api.example/s/" + "f".repeat(64) + "/v1/events", "original"]]);
  assert.equal(reads, 1);
  assert.equal(eventReads, 1);
  const broken = Object.defineProperty({}, "attempt_id", {
    enumerable: true,
    get() {
      throw new Error("PRIVATE");
    },
  });
  await assert.rejects(
    client.checks.assess(broken, "test"),
    (error) => error instanceof ShieldError && error.message === "invalid_payload",
  );
  assert.equal(calls.length, 1);
});

/*
 * One connection configuration governs all four operations. A submitted form cannot
 * override the site, and domain rejection must never trigger a search for an accepted
 * alternative.
 */
test("Keeps site binding independent of the recipient domain", async (t) => {
  const history = [];
  t.mock.method(globalThis, "fetch", async (url, request) => {
    history.push({
      url,
      body: JSON.parse(request.body),
      env: new Headers(request.headers).get("X-Shield-Environment"),
    });
    return new Response(null, { status: 403 });
  });
  const attempt = {
    domain: "foreign.example",
    attempt_id: "attempt",
    flow_id: "flow",
    action: "auth.register",
    occurred_at: "2026-12-26T12:00:00Z",
  };
  const email = { domain: "mail.example", address_ref: "alias" };
  for (const site of [{}, { domain: "shop.example", environment: "test" }]) {
    const client = Shield.connect({
      ...site,
      baseUrl: "https://api.example/s/" + "f".repeat(64),
      apiKey: "s".repeat(48),
      policyVersion: 1,
      mode: "enforce",
    });
    const calls = {
      assess: () =>
        client.checks.assess(
          {
            ...attempt,
            sdk_version: undefined,
            channel: "web",
            actor: { type: "guest", session_ref: "session" },
            email,
          },
          "attempt",
        ),
      events: () =>
        client.events.send(
          {
            ...attempt,
            type: "local.denied",
            event_id: "event",
            policy_version: 2,
          },
          "event",
        ),
      "email/check": () => client.checks.email(email, "email"),
      "ip/check": () => client.checks.ip("192.0.2.7", "ip"),
    };
    for (const [path, call] of Object.entries(calls)) {
      await assert.rejects(
        call,
        (e) => e instanceof ShieldError && e.status === 403 && !e.retryable,
      );
      assert.equal(history.length, 1);
      const { url, body, env } = history.pop();
      assert.equal(env, site.environment ?? "live");
      assert.equal(url, "https://api.example/s/" + "f".repeat(64) + "/v1/" + path);
      assert.equal(Object.hasOwn(body, "domain"), Object.hasOwn(site, "domain"));
      assert.equal(body.domain, site.domain);
      assert.equal(body.policy_version, path === "events" ? 2 : 1);
      if (path === "assess") assert.equal(body.sdk_version, "ts_1_0_0");
      if (path === "assess" || path === "email/check") {
        assert.deepEqual(body.email, email);
      }
    }
  }
});

test("Never grants access or reveals arbitrary text during failure recovery", async (t) => {
  const cases = JSON.parse(readFileSync(new URL("./fixtures/sdk/recovery-contract.json", import.meta.url)));
  const client = Shield.connect({
    baseUrl: "https://api.example/s/" + "f".repeat(64),
    domain: "mail.example",
    environment: "test",
    mode: "enforce",
    apiKey: "a".repeat(48),
    policyVersion: 1,
  });
  for (const [status, code, retryable, defer, deny] of cases) {
    const mock = t.mock.method(globalThis, "fetch", async () =>
      contractResponse({ code, retryable }, { status }),
    );
    await assert.rejects(client.events.send({ event_id: "demo" }, "operation_1"), (error) => {
      assert.ok(error instanceof ShieldError);
      assert.equal(error.recoveryAction("defer"), defer);
      assert.equal(error.recoveryAction("deny"), deny);
      assert.equal(error.recoveryAction(), deny);
      assert.ok(!JSON.stringify(error).includes("UNTRUSTED"));
      return true;
    });
    mock.mock.restore();
  }
  for (const reason of ["transport_failed", "deadline_exceeded", "invalid_response"]) {
    assert.equal(new ShieldError(reason).recoveryAction("defer"), "reconcile");
  }
});
