import { test } from "node:test";
import { strict as assert } from "node:assert";
import { validDetails } from "../dist/modules/checks/evidence.js";

/*
 * These records also pass through the in-process policy evaluator. It receives ordinary
 * JavaScript arrays before serialization, so absent slots must fail like explicit nulls.
 */
const observation = {
  source: "local",
  category: "hosting",
  observed_at: "2026-12-01T12:00:00Z",
  status: "detected",
  source_version: "v1",
  confidence: "medium",
};

/**
 * Model deployment and project enforcement are separate switches. Observations
 * may accompany either policy, but only an enforced canary can affect a decision.
 */
test("Disallows applied predictions in observational modes", () => {
  const model = { version: "classifier", mode: "canary", probability: 0.7, applied: true };
  assert.ok(validDetails({ mode: "enforce", model }));
  assert.ok(validDetails({ mode: "shadow", model: { ...model, applied: false } }));
  assert.equal(validDetails({ mode: "shadow", model }), false);
  assert.equal(validDetails({ mode: "enforce", model: { ...model, mode: "shadow" } }), false);
});

test("Accepts omitted evidence and dense arrays without inventing missing evidence", () => {
  assert.ok(validDetails({}));
  assert.ok(validDetails({ campaign_reasons: [], network_evidence: [] }));
  assert.ok(
    validDetails({
      campaign_reasons: ["REGISTRATION_CORROBORATED"],
      network_evidence: [observation, { ...observation, status: "missing" }],
    }),
  );
});

test("Rejects an invalid campaign reason even after a confirmed registration reason", () => {
  const valid = "REGISTRATION_CORROBORATED";
  for (const reasons of [
    null,
    valid,
    { 0: valid },
    [valid, false],
    [valid, {}],
    [valid, "  "],
    [valid, null],
    [valid, , valid],
  ]) {
    assert.equal(validDetails({ campaign_reasons: reasons }), false);
  }
});

test("Rejects incomplete network rows and extra private data anywhere in a list", () => {
  for (const rows of [
    null,
    {},
    observation,
    [observation, null],
    [observation, []],
    [observation, , observation],
  ]) {
    assert.equal(validDetails({ network_evidence: rows }), false);
  }
  for (const invalid of [
    { category: null },
    { source: 12 },
    { observed_at: "not-an-instant" },
    { status: "unknown" },
    { source_version: {} },
    { confidence: "certain" },
    { ip: "192.0.2.1" },
  ]) {
    assert.equal(
      validDetails({ network_evidence: [observation, { ...observation, ...invalid }] }),
      false,
    );
  }
});

test("Mail generation evidence uses the API source identifier, not the dotted model version", () => {
  const evidence = {
    category: "generation",
    status: "passed",
    reason: "NAME_LOW",
    source: "local_heuristic",
    source_version: "random-email-v3-4",
    observed_at: "2026-12-31T06:18:18.16244Z",
  };
  assert.equal(validDetails({ mail_evidence: [evidence] }), true);
  for (const source_version of ["random-email-v3.4", "random-email-v3/4", "", "v".repeat(81)]) {
    assert.equal(validDetails({ mail_evidence: [{ ...evidence, source_version }] }), false);
  }
});
