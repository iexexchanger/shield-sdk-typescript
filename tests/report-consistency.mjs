import { test } from "node:test";
import assert from "node:assert/strict";
import { Shield } from "../dist/index.js";
import { contractResponse } from "./http-fixture.js";

const period = { from: "2026-12-01T00:00:00Z", to: "2026-12-02T00:00:00Z" };
const metadata = {
  schema_version: "reports-1",
  language: "en",
  accuracy: "exact",
  snapshot_id: "snapshot_1",
  data_until: period.to,
  as_of: period.to,
};
const sample = {
  unit: "attempt",
  basis: "initial",
  scale_version: "bands-1",
  coverage: { eligible: 3, assessed: 2, complete: 1, partial: 1, not_assessed: 1, ratio: 2 / 3 },
  application: { expected: 1, confirmed: 1, pending: 0, different_among_confirmed: 0 },
  outcomes: { confirmed_abuse: 1, known: 2, status: "provisional" },
  risk_bands: { R0: 1, R1: 0, R2: 0, R3: 0, R4: 1, R5: 0, R6: 0 },
};

/**
 * Keep transport metadata valid in every case. A failure should come from the report's
 * business fields rather than an unrelated connection or response-header check.
 */
function reportsFor(t, snapshot) {
  const client = Shield.connect({
    baseUrl: "https://api.example/s/" + "a".repeat(64),
    apiKey: "k".repeat(48),
    mode: "enforce",
    policyVersion: 1,
  });
  t.mock.method(globalThis, "fetch", async () => contractResponse({ ...metadata, ...snapshot() }));
  return client.reports;
}

test("Matches the summary population to the selected unit and basis", async (t) => {
  let patch = { unit: "assessment", basis: "all" };
  const reports = reportsFor(t, () => ({ ...sample, previous: sample, ...patch }));
  await reports.summary({ ...period, unit: "assessment" });
  await reports.summary({ ...period, basis: "all" });
  await assert.rejects(reports.summary(period), /invalid_response/);
  for (patch of [{ basis: "all" }, { unit: undefined }, { scale_version: "bands-2" }]) {
    await assert.rejects(reports.summary(period), /invalid_response/);
  }
});

/**
 * The coverage endpoint omits the previous period but describes the same
 * population as summary. Observations are separate from enforced decisions.
 */
test("Coverage binds the requested population, scale and observation count", async (t) => {
  let result = { ...sample, application: { ...sample.application, observed: 1 } };
  const reports = reportsFor(t, () => result);
  assert.equal((await reports.coverage(period)).application.observed, 1);
  result = { ...sample, unit: undefined, basis: undefined, scale_version: undefined };
  await reports.coverage(period);
  result = { ...sample, unit: "assessment", basis: "all" };
  await reports.coverage({ ...period, basis: "all" });
  await assert.rejects(reports.coverage(period), /invalid_response/);
  for (const patch of [
    { unit: "assessment" },
    { basis: "all" },
    { scale_version: "bands-2" },
    { unit: null },
    { previous: { ...sample, application: { ...sample.application, observed: -1 } } },
    { application: { ...sample.application, observed: -1 } },
    { application: { ...sample.application, observed: "1" } },
  ]) {
    result = { ...sample, ...patch };
    await assert.rejects(reports.coverage(period), /invalid_response/);
  }
});

test("Reconciles coverage for both periods and accepts explicitly unavailable ratios", async (t) => {
  let coverage = sample.coverage;
  const reports = reportsFor(t, () => ({ ...sample, previous: { ...sample, coverage } }));
  await reports.summary(period);
  coverage = {
    ...sample.coverage,
    eligible: null,
    ratio: null,
    ratio_reason: "inconsistent_windows",
    inconsistent: true,
    reconciled_assessed: 2,
    reconciled_eligible: 1,
  };
  await reports.summary(period);
  for (const patch of [
    { ratio: 1 },
    { reconciled_assessed: 1 },
    { reconciled_assessed: 1, ratio: 1 / 3 },
    { reconciled_assessed: 3, ratio: 1 },
    { eligible: 0, ratio: null },
    { eligible: null, ratio: null, reconciled_assessed: 3 },
    { outside_windows: 1 },
    { reconciled_eligible: 5 },
    { submitted: -1 },
    { retries: "0" },
    { technical_errors: null },
    { windows: 0.25 },
    { eligible: null, ratio: null, ratio_reason: "unexpected" },
  ]) {
    coverage = { ...sample.coverage, ...patch };
    await assert.rejects(reports.summary(period), /invalid_response/);
  }
});

test("Rejects impossible abuse counts and unsafe sums of individually safe bands", async (t) => {
  let result = { ...sample, outcomes: { ...sample.outcomes, known: 0 } };
  const reports = reportsFor(t, () => result);
  await assert.rejects(reports.coverage(period), /invalid_response/);
  const largest = Number.MAX_SAFE_INTEGER;
  result = {
    ...sample,
    risk_bands: { ...sample.risk_bands, R0: largest },
    coverage: {
      ...sample.coverage,
      complete: largest,
      assessed: largest + 1,
      eligible: null,
      ratio: null,
    },
  };
  await assert.rejects(reports.coverage(period), /invalid_response/);
});

test("Validates the full assessment detail independently of the matching identifier", async (t) => {
  const quality = {
    known: 1,
    applicable: 1,
    tor_conflict: false,
    campaign_truncated: false,
    missing: [],
    stale: [],
    unavailable: [],
  };
  const detail = {
    assessment_id: "assessment_1",
    attempt_id: "attempt_1",
    action: "auth.register",
    decision: "allow",
    evaluated_at: period.from,
    assessment_status: "complete",
    risk_score: 0,
    risk_band: "R0",
    risk: { email: 0, network: 0, behavior: 0, history: 0 },
    primary_category: null,
    categories: [],
    evidence: [],
    related_steps: [],
    timeline: [
      {
        type: "decision.applied",
        at: period.from,
        recorded_at: period.from,
        assessment_id: "previous_step",
        source: "backend",
        applied_decision: "allow",
      },
      {
        type: "feedback.legitimate",
        at: period.from,
        recorded_at: period.from,
        assessment_id: null,
        source: "operator",
        applied_decision: null,
      },
    ],
    message: "Allowed",
    scale_version: "bands-1",
    data_quality: quality,
  };
  let patch = {};
  const reports = reportsFor(t, () => ({ ...detail, ...patch }));
  await reports.assessment(detail.assessment_id);

  /*
   * Each related decision is a full assessment for the same attempt.
   * Only the requested decision carries the attempt-wide timeline.
   */
  const { timeline, related_steps, ...step } = detail;
  const previous = { ...step, assessment_id: "previous_step", decision: "review" };
  patch = { related_steps: [previous] };
  const result = await reports.assessment(detail.assessment_id);
  assert.deepEqual(result.related_steps, [previous]);
  for (patch of [
    { data_quality: { ...quality, known: 2 } },
    { data_quality: { ...quality, stale: [""] } },
    { attempt_id: undefined },
    { action: "unrecognized" },
    { decision: "ok" },
    { evaluated_at: "invalid" },
    { primary_category: undefined },
    { evidence: [null] },
    { related_steps: [[]] },
    { related_steps: [step] },
    { related_steps: [previous, previous] },
    { related_steps: [{ ...previous, attempt_id: "another_attempt" }] },
    { related_steps: [{ ...previous, action: "exchange.create" }] },
    { related_steps: [{ ...previous, risk_score: 75 }] },
    { related_steps: [{ ...previous, data_quality: null }] },
    { timeline: undefined },
    { timeline: {} },
    { timeline: [null] },
    { timeline: Array(5001).fill(detail.timeline[0]) },
    ...Object.keys(detail.timeline[0]).map((key) => ({
      timeline: [{ ...detail.timeline[0], [key]: undefined }],
    })),
    ...[
      { type: "" },
      { at: "yesterday" },
      { recorded_at: false },
      { assessment_id: [] },
      { source: 42 },
      { applied_decision: "unknown" },
    ].map((event) => ({ timeline: [{ ...detail.timeline[0], ...event }] })),
    { message: "" },
  ]) {
    await assert.rejects(reports.assessment(detail.assessment_id), /invalid_response/);
  }
});

test("Direct page reads require progress while an empty change feed may retain its cursor", async (t) => {
  const cursor = "d".repeat(128);
  let page = { items: [], next_cursor: cursor };
  const reports = reportsFor(t, () => page);
  await assert.rejects(reports.attempts({ ...period, cursor }), /invalid_response/);
  const position = "e97ba9a4-f6a1-452a-9548-eb9a04209203";
  page = { items: [], next_cursor: position, has_more: false };
  await reports.changes(position);
});

const bands = [
  { code: "R0", min: 0, max: 9 },
  { code: "R1", min: 10, max: 29 },
  { code: "R2", min: 30, max: 44 },
  { code: "R3", min: 45, max: 59 },
  { code: "R4", min: 60, max: 69 },
  { code: "R5", min: 70, max: 84 },
  { code: "R6", min: 85, max: 100 },
];
const criterion = {
  action: "auth.register",
  signal: "TOR",
  category: "network",
  unit: "flag",
  requires: ["ip"],
  enabled: true,
  threshold: 1,
  points: 25,
  effect: "review",
  excepted: false,
};
const catalog = {
  methods: ["summary"],
  dimensions: ["action"],
  sections: ["coverage"],
  max_page_size: 200,
  max_group_by: 2,
  snapshot_seconds: 900,
  max_days: {},
  limits: {},
  unit: ["attempt", "assessment"],
  basis: ["initial", "all"],
  scale_version: "bands-1",
  assessment_statuses: ["complete", "partial", "not_assessed"],
  risk_bands: bands,
  policy_version: null,
  criteria: [],
};

test("Requires complete catalog definitions for the active scale and policy", async (t) => {
  let patch = {};
  const reports = reportsFor(t, () => ({ ...catalog, ...patch }));
  await reports.catalog();
  patch = {
    policy_version: 1,
    effective_from: period.from,
    review_at: 30,
    risk_bands: [...bands].reverse(),
    criteria: [criterion],
  };
  assert.deepEqual((await reports.catalog()).criteria, [criterion]);
  for (patch of [
    { methods: [""] },
    { methods: ["  "] },
    { methods: ["summary\n"] },
    { methods: ["x".repeat(2049)] },
    { methods: ["summary", "summary"] },
    { scale_version: "bands-2" },
    { max_page_size: 201 },
    { assessment_statuses: ["complete", "complete", "partial"] },
    { policy_version: 1 },
    { risk_bands: bands.map((band) => band.code) },
    { risk_bands: [...bands.slice(0, 6), bands[0]] },
    { risk_bands: [{ ...bands[0], min: 1 }, ...bands.slice(1)] },
    { risk_bands: [{ ...bands[0], max: 10 }, ...bands.slice(1)] },
    { criteria: [{ ...criterion, requires: [null] }] },
    { criteria: [{ ...criterion, excepted: 1 }] },
    { criteria: [{ ...criterion, window_seconds: -1 }] },
    { criteria: [{ ...criterion, exception_until: "now" }] },
  ]) {
    await assert.rejects(reports.catalog(), /invalid_response/);
  }
});

test("Reports and their iterators reject rows from unrelated endpoints", async (t) => {
  const attempt = {
    assessment_id: "assessment_1",
    attempt_id: "attempt_1",
    action: "auth.register",
    decision: "review",
    evaluated_at: period.from,
    assessment_status: "complete",
    risk_band: "R2",
    risk_score: 30,
    primary_category: null,
  };
  let row;
  const reports = reportsFor(t, () => ({ items: [row] }));
  for (const [method, valid, invalid] of [
    [
      "attempts",
      attempt,
      [
        { risk_score: 29 },
        { primary_category: "!" },
        { risk_level: "low" },
        { assessment_status: "not_assessed" },
      ],
    ],
    [
      "attempts",
      { ...attempt, assessment_status: "not_assessed", risk_score: null, risk_band: null },
      [{ risk_score: 0 }],
    ],
    [
      "campaigns",
      { campaign_id: "campaign_1", attempts: 2 },
      [{ campaign_id: "" }, { attempts: 1.1 }],
    ],
    ["breakdown", { kind: "unknown", count: 1 }, [{ kind: "test" }, { count: -1 }]],
    [
      "timeseries",
      { ...sample, ...period, partial: false },
      [{ partial: 1 }, { from: period.to }, { coverage: undefined }, { outcomes: {} }],
    ],
  ]) {
    row = valid;
    assert.deepEqual((await reports[method](period)).items, [valid]);
    for (const patch of invalid) {
      row = { ...valid, ...patch };
      await assert.rejects(reports[method](period), /invalid_response/);
      await assert.rejects(reports.pages(method, period).next(), /invalid_response/);
    }
  }
  const histogram = { R0: Number.MAX_SAFE_INTEGER, R1: 0, R2: 0, R3: 0, R4: 0, R5: 0, R6: 0 };
  row = { ...period, partial: false, risk_bands: histogram };
  const selected = { ...period, include: ["risk_bands"] };
  await reports.timeseries(selected);
  histogram.R1 = 1;
  await assert.rejects(reports.timeseries(selected), /invalid_response/);

  row = { ...period, partial: false, coverage: sample.coverage };
  await reports.timeseries({ ...period, include: ["coverage"] });
  await assert.rejects(
    reports.timeseries({ ...period, include: ["application"] }),
    /invalid_response/,
  );
});

test("Validates counters and the required usage and campaign documents", async (t) => {
  let data = { attempts: 1, tor_conflicts: 0, unknown: 0 };
  const reports = reportsFor(t, () => data);
  await reports.network(period);
  data.unknown = Number.MAX_SAFE_INTEGER + 1;
  await assert.rejects(reports.network(period), /invalid_response/);
  data = { campaign_id: "campaign_1", attempts: 2, daily: { "2026-12-01": 2 } };
  await reports.campaign(data.campaign_id);
  delete data.daily;
  await assert.rejects(reports.campaign(data.campaign_id), /invalid_response/);
  data = { units: 1, receipts: 1, reported_retries: null, balance: {} };
  await reports.usage(period);
  data.reported_retries = -1;
  await assert.rejects(reports.usage(period), /invalid_response/);
  data.reported_retries = 0;
  delete data.balance;
  await assert.rejects(reports.usage(period), /invalid_response/);
});

test("Change positions must cross the decimal boundary numerically, with or without gaps", async (t) => {
  const rows = Array.from({ length: 12 }, (_, index) => ({
    operation: "assessment",
    assessment_id: "as_" + (index + 1),
    cursor: "00000000-0000-4000-8000-" + String(index + 1).padStart(12, "0"),
    recorded_at: period.from,
    object_version: String(index + 1),
  }));
  let items = rows;
  const reports = reportsFor(t, () => ({
    items,
    has_more: false,
    next_cursor: items.at(-1).cursor,
  }));
  const page = await reports.changes(undefined, 12);
  assert.equal(page.items[8].object_version, "9");
  assert.equal(page.items[9].object_version, "10");
  items = [rows[8], rows[10]];
  await reports.changes();
  items = [...rows].sort((a, b) => a.object_version.localeCompare(b.object_version));
  await assert.rejects(reports.changes(), /invalid_response/);
});

test("Campaign details must echo the requested identifier even for a valid daily series", async (t) => {
  const detail = { campaign_id: "campaign_1", attempts: 2, daily: { "2026-12-01": 2 } };
  const reports = reportsFor(t, () => detail);
  const accepted = await reports.campaign("campaign_1");
  assert.equal(accepted.campaign_id, "campaign_1");
  await assert.rejects(reports.campaign("campaign_2"), /invalid_response/);
  detail.daily = { "2024-02-29": 1, "2024-03-01": 1 };
  await reports.campaign("campaign_1");
  for (const daily of [
    [],
    {},
    { "2026-12-01": -1 },
    { "2026-12-01": "2" },
    { "2026-12-01": 1.5 },
    { "2026-12-01": 1 },
    { "2026-12-01": 2, "2026-12-02": 1 },
    { "2026-02-29": 2 },
    { "2026-12-01T00:00:00Z": 2 },
  ]) {
    detail.daily = daily;
    await assert.rejects(reports.campaign("campaign_1"), /invalid_response/);
  }
});
