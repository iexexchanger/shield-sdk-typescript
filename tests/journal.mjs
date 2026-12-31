import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Shield, ShieldError } from "../dist/index.js";

const local = Shield.local();

const { event } = JSON.parse(
  readFileSync(new URL("./fixtures/sdk/integration-contract.json", import.meta.url)),
);

/*
 * Database integration exercises the actual SQL functions separately. This fixture
 * isolates transaction ownership, payload immutability and failure classification without
 * exposing exception content.
 */
test("Reuses the original ID and bytes after a delivery interruption", async () => {
  let stored;
  let outcome;
  let firstKey;
  const db = {
    inTransaction: false,
    async scalar(sql, args) {
      assert.equal(args[0], "project");
      if (sql.includes("enqueue_event")) {
        const body = JSON.parse(args[1]);
        assert.equal(body.sequence, undefined);
        stored = { ...body, sequence: 12 };
        return "12";
      }
      if (sql.includes("claim_event")) {
        return JSON.stringify({ event_id: event.event_id, event: stored });
      }
      if (sql.includes("finish_event")) {
        outcome = args.slice(3);
        return outcome[0] === "retry" ? "pending" : "accepted";
      }
      return "recorded";
    },
  };
  const journal = local.integration.journal(db, "project", "app");
  await assert.rejects(journal.enqueue(event, "registration"));
  db.inTransaction = true;
  await assert.rejects(journal.enqueue({ ...event, url: "private" }, "registration"));
  assert.equal(await journal.enqueue(event, "registration"), 12);
  await assert.rejects(journal.deliver({}));
  db.inTransaction = false;
  assert.equal(
    await journal.deliver({
      async send(message, key) {
        assert.deepEqual(message, stored);
        firstKey = key;
        throw new ShieldError("timeout", 503, true, 1401);
      },
    }),
    "pending",
  );
  assert.deepEqual(outcome, ["retry", 2]);
  assert.equal(
    await journal.deliver({
      async send(message, key) {
        assert.equal(key, firstKey);
        assert.deepEqual(message, stored);
        return { code: "event_accepted", event_id: message.event_id };
      },
    }),
    "accepted",
  );
  assert.deepEqual(outcome, ["accepted", 0]);
  const sender = {
    async send(message) {
      return { code: "event_accepted", event_id: message.event_id };
    },
  };
  await journal.deliverScoped(new Map([["events.payment", sender]]));
  assert.deepEqual(outcome, ["permanent", 0]);
  await journal.deliverScoped(new Map([["events.backend", sender]]));
  assert.deepEqual(outcome, ["accepted", 0]);
});

test("Distinguishes retries and form errors from new checks during preflight", async () => {
  const input = {
    attempt_id: "A",
    action: "auth.register",
    actor: { type: "guest", session_ref: "visitor" },
    network: { ip_ref: "a".repeat(64) },
    channel: "web",
    flow_id: "signup",
    occurred_at: "2026-12-26T11:30:00Z",
  };
  let state = "new";
  let reads = 0;
  const db = {
    async scalar(sql, fields) {
      reads++;
      if (sql.includes("hour_counts")) {
        assert.deepEqual(fields.slice(0, 5), [
          "proj",
          "auth.register",
          "registration",
          "web",
          "ts_1_0_0",
        ]);
        return JSON.stringify({
          attempts: 10,
          submitted: 8,
          technical_errors: 2,
          retries: 7,
          applied: 5,
          completed: 4,
        });
      }
      assert.ok(sql.includes("check_state"));
      assert.deepEqual(fields, ["proj", "A", "auth.register", "registration", "web", "ts_1_0_0"]);
      return state;
    },
  };
  const journal = local.integration.journal(db, "proj", "web");
  await assert.rejects(
    journal.preflight({ ...input, secret: "private" }, "registration"),
    /invalid_assessment_context/,
  );
  await assert.rejects(journal.preflight({ ...input, step: "repeat" }, "registration"));
  assert.equal(reads, 0);
  for (const [status, bound] of Object.entries({
    new: 1,
    prepared: 1,
    transmitted: 1,
    applied: 0,
    completed: 0,
    conflict: 0,
  })) {
    state = status;
    assert.deepEqual(await journal.preflight(input, "registration"), {
      state: status,
      max_units: bound,
    });
  }
  state = "unrecognized";
  await assert.rejects(journal.preflight(input, "registration"), /invalid_journal_result/);
  const estimate = await journal.estimateHour(
    "auth.register",
    "registration",
    "web",
    Math.floor(Date.now() / 3600000) * 3600 - 7200,
  );
  assert.equal(estimate.max_units, 8);
  assert.equal(estimate.retries, 7);
  assert.equal(estimate.attempts, 10);
});

/**
 * A handler may reuse its form object immediately after starting a database
 * call. The returned command must still match the digest bound to the journal.
 */
test("Concurrent journal operations own their nested assessment data", async () => {
  const digests = new Map();
  const db = {
    inTransaction: false,
    /**
     * Store the digest received by the database adapter before its promise resolves.
     * A later comparison against the returned command detects mutations across await.
     */
    async scalar(query, params) {
      assert.ok(query.includes("bind_check"));
      digests.set(params[1], params.at(-1));
      return "recorded";
    },
  };
  const journal = local.integration.journal(db, "project", "queue");
  const input = local.checks.prepareScreen({
    email: { domain: "example.test", address_ref: "first" },
  });
  const first = journal.beginProfile("registration", input);
  input.email.address_ref = "second";
  input.attempt_id = "second";
  const second = journal.beginProfile("registration", input);
  input.email.address_ref = "third";
  const [one, two] = await Promise.all([first, second]);
  assert.equal(one.assessment.email.address_ref, "first");
  assert.equal(two.assessment.email.address_ref, "second");
  assert.notEqual(one.idempotency_key, two.idempotency_key);
  for (const { assessment } of [one, two]) {
    const digest = createHash("sha256").update(JSON.stringify(assessment)).digest("hex");
    assert.equal(digest, digests.get(assessment.attempt_id));
  }
});

test("Preserves a profile on retry and distinguishes requeue from acknowledgment", async () => {
  const input = {
    attempt_id: "repeat",
    action: "auth.register",
    flow_id: "register",
    channel: "web",
    actor: { type: "new", session_ref: "session" },
    email: { domain: "unit.example", address_ref: "masked" },
    occurred_at: new Date().toISOString(),
  };
  let digest;
  const health = {
    missing_submission: 1,
    missing_decision: 2,
    missing_outcome: 3,
    transport_errors: 0,
    pending: 1,
    stale_leases: 0,
    held: 0,
    recovered: 0,
  };
  const db = {
    inTransaction: false,
    async scalar(query, params) {
      if (query.includes("bind_check")) {
        assert.ok(!JSON.stringify(params).includes("masked"));
        const received = params.at(-1);
        if (digest && digest !== received) throw new Error("integration_attempt_conflict");
        digest = received;
        return "recorded";
      }
      if (query.includes("recover_events")) return "1";
      if (query.includes("journal_health")) return JSON.stringify(health);
      throw new Error("unexpected_query");
    },
  };
  const journal = local.integration.journal(db, "project", "queue");
  const initial = await journal.beginProfile("registration", input);
  assert.deepEqual(await journal.beginProfile("registration", input), initial);
  await assert.rejects(
    journal.beginProfile("registration", { ...input, flow_id: "changed" }),
    /integration_attempt_conflict/,
  );
  assert.equal(await journal.recover(), 1);
  assert.deepEqual(await journal.health(), health);
  health.recovered = -1;
  await assert.rejects(journal.health(), /invalid_journal_result/);
  await assert.rejects(journal.recover(101), /integration_recovery_batch/);
  assert.equal(
    new ShieldError("request_failed", 429, false, 0, "en", "quota_exhausted").quotaExhausted(),
    true,
  );
  assert.equal(
    new ShieldError("request_failed", 429, true, 0, "en", "rate_limited").quotaExhausted(),
    false,
  );
});

/**
 * Treat the database result as an external value. An array, a malformed
 * record or a claim without an event identifier cannot stand in for an idle
 * queue or authorize the worker to finish an unidentified lease.
 */
test("Rejects malformed claim and health records without exposing their contents", async () => {
  let raw;
  const journal = local.integration.journal(
    {
      inTransaction: false,
      /**
       * Deliver exactly the requested fixture. A completion query would mean
       * that the worker attempted to mark an unidentified task as processed.
       */
      async scalar(sql) {
        assert.match(sql, /claim_event|journal_health|hour_counts/);
        return raw;
      },
    },
    "project",
    "queue",
  );
  const sender = {
    /**
     * No fixture in this test represents a sendable event. Fail immediately
     * if the queue ever reaches the application transport.
     */
    async send() {
      assert.fail("unexpected event delivery");
    },
  };
  const hour = Math.floor(Date.now() / 3600000) * 3600 - 7200;
  for (raw of ["null", "[]", "private invalid data", '{"event_id":3}']) {
    await assert.rejects(journal.deliver(sender), { message: "invalid_journal_result" });
    await assert.rejects(journal.health(), { message: "invalid_journal_result" });
    await assert.rejects(journal.estimateHour("auth.register", "registration", "web", hour), {
      message: "invalid_journal_result",
    });
  }
  raw = "{}";
  assert.equal(await journal.deliver(sender), "empty");
});

/**
 * Queue builders must own the complete hourly payload. Reusing a mutable
 * counter object for a subsequent hour cannot rewrite the previous document.
 */
test("Prepared reconciliation events retain their original counters", () => {
  const hour = Math.floor(Date.now() / 3600000) * 3600000 - 7200000;
  const window = {
    starts_at: new Date(hour).toISOString(),
    channel: "web",
    attempts: 7,
    submitted: 6,
    technical_errors: 1,
    retries: 3,
    applied: 5,
    completed: 2,
  };
  const draft = {
    event_id: "hourly",
    type: "integration.window",
    action: "auth.register",
    policy_version: 1,
    occurred_at: new Date().toISOString(),
    window,
  };
  const first = local.integration.event(draft, "registration", "queue", 1);
  window.attempts = 11;
  const next = local.integration.event(draft, "registration", "queue", 2);
  window.attempts = 0;
  assert.equal(first.window.attempts, 7);
  assert.equal(next.window.attempts, 11);
});
