import { contractResponse } from "./http-fixture.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Shield } from "../dist/index.js";
const { request: query, response: snapshot } = JSON.parse(
  readFileSync(new URL("./fixtures/api/examples/reports.json", import.meta.url)),
);
const baseUrl = "https://api.example/s/" + "c".repeat(64);
const config = {
  baseUrl,
  apiKey: "k".repeat(48),
  mode: "enforce",
  policyVersion: 1,
  domain: "private.example",
  language: "ru",
};
const window = { from: query.from, to: query.to };
const { assessment: attempt } = JSON.parse(
  readFileSync(new URL("./fixtures/sdk/report-details-contract.json", import.meta.url)),
);
const first = { ...snapshot, items: [attempt], next_cursor: "d".repeat(128) };
const last = { ...snapshot, items: [{ ...attempt, assessment_id: "next", attempt_id: "last" }] };

/**
 * A successful HTTP response to cancellation must confirm the final state.
 * The gateway returns file metadata only while a job is ready for download.
 */
test("Requires a cancellation receipt and keeps manifests exclusive to ready exports", async (t) => {
  const job = {
    ...snapshot,
    export_id: "f".repeat(64),
    format: "csv",
    expires_at: "2027-01-01T00:00:00Z",
  };
  const manifest = {
    bytes: 0,
    rows: 0,
    sha256: createHash("sha256").digest("hex"),
    encoding: "identity",
  };
  let reply;
  t.mock.method(globalThis, "fetch", async () => contractResponse(reply));
  const { cancel, status } = Shield.connect(config).exports;
  for (const state of ["ready", "queued", "failed", "cancelled"]) {
    reply = { ...job, status: state, ...(state === "ready" ? manifest : {}) };
    assert.deepEqual(await status(job.export_id), reply);
    if (state === "cancelled") {
      assert.deepEqual(await cancel(job.export_id, "cancel_job"), reply);
    } else {
      await assert.rejects(cancel(job.export_id, "cancel_job"), /invalid_response/);
    }
    if (state !== "ready") {
      for (const [field, value] of Object.entries(manifest)) {
        reply = { ...job, status: state, [field]: value };
        await assert.rejects(status(job.export_id), /invalid_response/);
      }
    }
  }
});

test("Uses distinct payloads and operation keys for summary, pages and exports", async (t) => {
  const sent = [];
  const file = Buffer.from("count\n960\n");
  const ready = {
    ...snapshot,
    export_id: "e".repeat(64),
    status: "ready",
    format: "csv",
    expires_at: "2027-01-01T00:00:00Z",
    bytes: file.length,
    rows: 1,
    encoding: "identity",
    sha256: createHash("sha256").update(file).digest("hex"),
    data_base64: file.toString("base64"),
  };
  const replies = [snapshot, first, last, ready, { ...ready, data_base64: "QQ==" }];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    sent.push({ url, ...options });
    return contractResponse(replies.shift());
  });
  const client = Shield.connect(config);
  const reports = client.reports;
  assert.deepEqual(await reports.summary(query, "summary_1"), snapshot);
  const attempts = [];
  for await (const page of reports.pages("attempts", window)) attempts.push(...page.items);
  assert.deepEqual(attempts, [...first.items, ...last.items]);
  assert.deepEqual(await client.exports.download("e".repeat(64)), file);
  await assert.rejects(client.exports.download("e".repeat(64)), /invalid_response/);
  assert.equal(sent[0].url, baseUrl + "/v1/reports/summary");
  assert.deepEqual(JSON.parse(sent[0].body), { ...query, language: "ru" });
  assert.equal(sent[0].headers["Accept-Language"], "ru");
  assert.equal(sent[0].headers["Idempotency-Key"], "summary_1");
  assert.equal(JSON.parse(sent[2].body).cursor, "d".repeat(128));
  assert.equal(new Set(sent.map((req) => req.headers["Idempotency-Key"])).size, sent.length);
});

/**
 * Construct multiple traversals with one application-owned filter before
 * either starts reading. Each first page must retain the original selection.
 */
test("Captures independent nested filters before the first deferred page read", async (t) => {
  const reports = Shield.connect(config).reports;
  const calls = [];
  t.mock.method(globalThis, "fetch", async (_url, request) => {
    calls.push(JSON.parse(request.body).filters.action);
    return contractResponse({ ...snapshot, items: [] });
  });
  const selection = { ...window, filters: { action: ["auth.register"] } };
  const registrations = reports.pages("attempts", selection);
  selection.filters.action[0] = "exchange.create";
  const orders = reports.pages("attempts", selection);
  selection.filters.action[0] = "email.send";
  assert.deepEqual(calls, []);
  await Promise.all([orders.next(), registrations.next()]);
  assert.deepEqual(calls, [["exchange.create"], ["auth.register"]]);
  const broken = reports.pages("attempts", { ...window, filters: () => null });
  await assert.rejects(broken.next(), /invalid_payload/);
  assert.equal(calls.length, 2);
});

test("Checks snapshot, metric and cursor consistency", async (t) => {
  const replies = [
    { ...snapshot, risk_bands: { ...snapshot.risk_bands, R1: 0 } },
    first,
    { ...last, snapshot_id: "other" },
    first,
    first,
  ];
  t.mock.method(globalThis, "fetch", async () => contractResponse(replies.shift()));
  const reports = Shield.connect(config).reports;
  await assert.rejects(reports.summary(query), /invalid_response/);
  for (let i = 0; i < 2; i++) {
    const pages = reports.pages("attempts", window);
    await pages.next();
    await assert.rejects(pages.next(), /invalid_response/);
  }
});

/**
 * Interleave two traversals and mutate the returned pages. Snapshot times
 * must be retained privately and compared at the gateway's full precision.
 */
test("Rejects changed snapshot times independently for overlapping iterators", async (t) => {
  const earlier = "2026-12-26T23:59:59.999999Z";
  const later = "2026-12-27T00:15:00.000001Z";
  const replies = [first, first, { ...last, as_of: later }, { ...last, data_until: earlier }];
  t.mock.method(globalThis, "fetch", async () => contractResponse(replies.shift()));
  const reports = Shield.connect(config).reports;
  const a = reports.pages("attempts", window);
  const b = reports.pages("attempts", window);
  const [left, right] = await Promise.all([a.next(), b.next()]);
  left.value.as_of = later;
  right.value.data_until = earlier;
  await assert.rejects(a.next(), /invalid_response/);
  await assert.rejects(b.next(), /invalid_response/);
});

test("Rejects invalid paths, profiles, sizes and personal data before fetch", async (t) => {
  const sent = t.mock.method(globalThis, "fetch", async () => contractResponse(snapshot));
  const reports = Shield.connect(config).reports;
  for (const [method, fields] of [
    ["../assess", {}],
    ["attempts", { profile: "another" }],
    ["summary", { to: "2028-12-27T00:00:00Z" }],
    ["attempts", { page_size: 201 }],
    ["registrations", { basis: "all" }],
    ["mail", { unit: "assessment" }],
    ["usage", { filters: { action: ["auth.register"] } }],
    ["exports/create", { report: "usage", format: "csv", filters: { action: ["auth.register"] } }],
    ["summary", { filters: { network: [" 192.0.2.1 "] } }],
    ["summary", { filters: { route: ["a\u0085b"] } }],
    ["summary", { filters: { email: ["private@example.test"] } }],
    ["breakdown", { group_by: ["action", "stage", "mode"] }],
  ]) {
    if (method === "../assess") {
      assert.equal(reports[method], undefined);
      await assert.rejects(reports.pages(method, window).next(), /invalid_payload/);
      continue;
    }
    if (method === "exports/create") {
      await assert.rejects(
        Shield.connect(config).exports.create(
          "usage",
          { ...window, filters: fields.filters },
          "csv",
          "export_1",
        ),
        /invalid_payload/,
      );
      continue;
    }
    await assert.rejects(reports[method]({ ...window, ...fields }), /invalid_payload/);
  }
  assert.equal(sent.mock.callCount(), 0);
});

test("Preserves exact change versions and missing risk in detail reports", async (t) => {
  const fixture = JSON.parse(
    readFileSync(new URL("./fixtures/sdk/report-details-contract.json", import.meta.url)),
  );
  const reports = Shield.connect(config).reports;
  let reply;
  t.mock.method(globalThis, "fetch", async () => contractResponse(reply));
  const change = (row) => ({
    ...fixture.metadata,
    items: [{ ...fixture.change, ...row }],
    next_cursor: fixture.change.cursor,
    has_more: false,
  });
  for (const operation of ["feedback", "incident", "outcome", "assessment", "deleted"]) {
    reply = change({ operation });
    assert.deepEqual(await reports.changes(), reply);
  }
  for (const object_version of fixture.invalid_versions) {
    reply = change({ object_version });
    await assert.rejects(reports.changes(), /invalid_response/);
  }
  const detail = { ...fixture.metadata, ...fixture.assessment };
  reply = detail;
  assert.deepEqual(await reports.assessment("check_2"), detail);
  reply = {
    ...detail,
    ...fixture.measured,
  };
  assert.deepEqual(await reports.assessment("check_2"), reply);
  for (const change of [
    { ...fixture.measured, risk: null },
    { ...fixture.measured, risk_score: 68 },
    { risk: fixture.measured.risk },
    { risk: undefined },
    { assessment_id: "other" },
    { risk_level: "minimal" },
    { risk_score: 0 },
    { data_quality: null },
  ]) {
    reply = { ...detail, ...change };
    await assert.rejects(reports.assessment("check_2"), /invalid_response/);
  }
});

test("Requires forward progress in publication order", async (t) => {
  const { change, metadata } = JSON.parse(
    readFileSync(new URL("./fixtures/sdk/report-details-contract.json", import.meta.url)),
  );
  const cursor = "b5818b5c-ac6e-4dbf-8d80-22fb79b96dcf";
  const older = { ...change, object_version: "9223372036854775806", cursor };
  const reports = Shield.connect(config).reports;
  let page;
  t.mock.method(globalThis, "fetch", async () => contractResponse(page));

  /*
   * These adjacent versions collapse into a single JavaScript number. An empty page may
   * retain its cursor without creating a new publication.
   */
  page = { ...metadata, items: [older, change], next_cursor: change.cursor, has_more: true };
  assert.deepEqual(await reports.changes(), page);
  page = { ...page, items: [], has_more: false };
  assert.deepEqual(await reports.changes(change.cursor), page);
  for (const items of [
    [change, older],
    [older, { ...change, object_version: older.object_version }],
    [older, { ...change, cursor }],
  ]) {
    page = { ...page, items, next_cursor: items.at(-1).cursor };
    await assert.rejects(reports.changes(), /invalid_response/);
  }
  page = { ...page, items: [older, change], next_cursor: change.cursor };
  await assert.rejects(reports.changes(cursor), /invalid_response/);
});

test("Checks serialized filter size before transmission", async (t) => {
  const reports = Shield.connect(config).reports;
  const sent = t.mock.method(globalThis, "fetch", async () => contractResponse(snapshot));
  const fields = [
    "action",
    "stage",
    "step",
    "channel",
    "route",
    "mode",
    "sdk_version",
    "policy_version",
    "decision",
    "applied_decision",
    "outcome",
    "category",
    "provider",
    "network",
    "campaign_id",
    "assessment_status",
  ];
  /*
   * Escaping embedded quotes increases the serialized byte count. Test the final wire limit
   * rather than the size of the original filter values.
   */
  const values = Array.from({ length: 20 }, (_, i) => '"'.repeat(120) + i);
  const filters = Object.fromEntries(fields.map((name) => [name, values]));
  assert.ok(Buffer.byteLength(JSON.stringify(filters)) > 65536);
  await assert.rejects(reports.summary({ ...window, filters }), /invalid_payload/);
  assert.equal(sent.mock.callCount(), 0);
});

test("Does not expose getter errors while preparing export filters", async (t) => {
  const sent = t.mock.method(globalThis, "fetch", async () => contractResponse(snapshot));
  const params = {
    ...window,
    get filters() {
      throw new Error("private form data");
    },
  };
  await assert.rejects(Shield.connect(config).exports.create("summary", params, "csv", "export1"), {
    message: "invalid_payload",
  });
  assert.equal(sent.mock.callCount(), 0);
});

test("Handles an 8 MiB base64 export without reparsing the long string", async (t) => {
  const file = Buffer.alloc(8 * 1024 * 1024, 0x61);
  const exportId = "e".repeat(64);
  t.mock.method(globalThis, "fetch", async () =>
    contractResponse({
      ...snapshot,
      export_id: exportId,
      status: "ready",
      format: "csv",
      expires_at: "2027-01-01T00:00:00Z",
      bytes: file.length,
      rows: 1,
      encoding: "identity",
      sha256: createHash("sha256").update(file).digest("hex"),
      data_base64: file.toString("base64"),
    }),
  );
  assert.deepEqual(await Shield.connect(config).exports.download(exportId), file);
});

test("Applies minute-report limits across short and long calendar days", async (t) => {
  const sent = t.mock.method(globalThis, "fetch", async () => contractResponse(snapshot));
  const reports = Shield.connect(config).reports;
  const common = { timezone: "America/New_York", interval: "minute" };
  const march = { ...common, from: "2026-03-08T05:00:00Z", to: "2026-03-09T04:00:00Z" };
  const november = { ...common, from: "2026-11-01T04:00:00Z", to: "2026-11-02T05:00:00Z" };
  for (const period of [march, november]) {
    await reports.summary(period);
    const to = new Date(Date.parse(period.to) + 1000).toISOString();
    await assert.rejects(reports.summary({ ...period, to }), /invalid_payload/);
  }
  assert.equal(sent.mock.callCount(), 2);
});

test("Withholds percentages when counters disagree", async (t) => {
  const missing = {
    eligible: null,
    ratio: null,
    ratio_reason: "inconsistent_windows",
    inconsistent: true,
    reconciled_eligible: 800,
    reconciled_assessed: 960,
  };
  let changes = missing;
  t.mock.method(globalThis, "fetch", async () =>
    contractResponse({ ...snapshot, coverage: { ...snapshot.coverage, ...changes } }),
  );
  const reports = Shield.connect(config).reports;
  const page = await reports.summary(query);
  assert.equal(page.coverage.ratio, null);
  assert.equal(page.coverage.reconciled_assessed, 960);
  for (changes of [
    { ratio: 1.01 },
    { inconsistent: true },
    { ratio_reason: "incomplete_windows" },
    { ...missing, reconciled_eligible: -1 },
  ]) {
    await assert.rejects(reports.summary(query), /invalid_response/);
  }
});

/**
 * The download method must return the bytes used to verify the manifest.
 * An empty file is legitimate. Noncanonical padding, extra whitespace
 * and same-length content changes cannot satisfy a ready job.
 */
test("Returns only canonical downloads matching the manifest", async (t) => {
  const ready = {
    ...snapshot,
    export_id: "f".repeat(64),
    status: "ready",
    format: "csv",
    expires_at: "2027-01-01T00:00:00Z",
    encoding: "identity",
    rows: 0,
    bytes: 1,
    data_base64: "QQ==",
    sha256: createHash("sha256").update("A").digest("hex"),
  };
  let reply = ready;
  t.mock.method(globalThis, "fetch", async () => contractResponse(reply));
  const { download } = Shield.connect(config).exports;

  assert.deepEqual(await download(ready.export_id), Buffer.from("A"));
  reply = { ...ready, bytes: 0, data_base64: "", sha256: createHash("sha256").digest("hex") };
  assert.deepEqual(await download(ready.export_id), Buffer.alloc(0));

  for (const changes of [
    { bytes: 2 },
    { data_base64: "QR==" },
    { data_base64: "QQ== " },
    { data_base64: "Qg==" },
    { data_base64: "Q===" },
  ]) {
    reply = { ...ready, ...changes };
    await assert.rejects(download(ready.export_id), {
      message: "invalid_response",
      retryable: false,
    });
  }
});
