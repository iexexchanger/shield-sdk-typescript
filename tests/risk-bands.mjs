import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { validDetails } from "../dist/modules/checks/evidence.js";
import { Shield } from "../dist/index.js";

const local = Shield.local();

test("Maps every measured score to one band and distinguishes missing risk from R0", () => {
  const base = {
    scale_version: "bands-1",
    assessment_status: "partial",
    categories: ["future.category"],
    primary_category: "future.category",
  };
  assert.equal(validDetails({ risk_score: 0 }), false);
  assert.equal(
    validDetails({
      ...base,
      risk_score: null,
      risk_band: null,
      risk: null,
      assessment_status: "not_assessed",
    }),
    true,
  );
  const limits = [9, 29, 44, 59, 69, 84, 100];
  for (let score = 0; score <= 100; score++) {
    const band = "R" + limits.findIndex((upper) => upper >= score);
    const body = {
      ...base,
      risk_score: score,
      risk_band: band,
      risk: { email: score, network: 0, behavior: 0, history: 0 },
    };
    assert.equal(validDetails(body), true);
    assert.equal(validDetails({ ...base, risk_score: score, risk_band: band }), false);
    for (const change of [
      { risk_band: "R7" },
      { risk_band: null },
      { categories: [] },
      { assessment_status: "not_assessed" },
      { scale_version: "unknown" },
      { categories: [...base.categories, ...base.categories] },
    ]) {
      assert.equal(validDetails({ ...body, ...change }), false);
    }
  }
});

test("Scopes server identity to the verified issuer, subject and project", () => {
  const key = "a".repeat(32);
  const value = local.registration.googleReference(key, "project", "accounts.google.com", "12345");
  assert.equal(
    value,
    createHmac("sha256", key)
      .update("shield-identity-v1\0project\0https://accounts.google.com\x0012345")
      .digest("hex"),
  );
  assert.equal(
    value,
    local.registration.googleReference(key, "project", "https://accounts.google.com", "12345"),
  );
  assert.notEqual(
    value,
    local.registration.googleReference(key, "another", "accounts.google.com", "12345"),
  );
  assert.throws(() =>
    local.registration.googleReference(key, "project", "accounts.google.com.example", "12345"),
  );
});

test("Keeps missing and conflicting addresses out of trusted network evidence", () => {
  const secret = "a".repeat(32);
  const proxies = ["10.0.0.0/8"];
  const origin = "192.0.2.1";
  assert.deepEqual(
    local.network.observe(
      "10.0.0.2",
      origin + ", 10.0.0.3",
      proxies,
      secret,
      "project",
      {},
      "::ffff:192.0.2.1",
    ),
    { status: "known", network: local.network.extract(origin, null, [], secret, "project") },
  );
  assert.deepEqual(local.network.observe(null, origin, proxies, secret, "project"), {
    status: "missing",
    reason: "no_peer",
  });
  assert.deepEqual(
    local.network.observe("10.0.0.2", origin, proxies, secret, "project", {}, "192.0.2.2"),
    { status: "conflict", reason: "origin_disagreement" },
  );
});

test("Returns network counters for one route only", () => {
  const proxy = "10.0.0.1";
  const proxies = ["10.0.0.0/8"];
  const key = "a".repeat(32);
  const known = local.network.observe(proxy, "192.0.2.1", proxies, key, "project");
  const missing = local.network.observe(proxy, null, proxies, key, "project");
  const conflict = local.network.observe(
    proxy,
    "192.0.2.1",
    proxies,
    key,
    "project",
    {},
    "192.0.2.2",
  );
  assert.deepEqual(missing, { status: "missing", reason: "invalid_forwarded_chain" });
  assert.deepEqual(local.network.diagnose([...Array(20).fill(known), missing, conflict]), {
    known: 20,
    missing: 1,
    conflict: 1,
    largest_group: 20,
    check_gateway: true,
  });
  assert.equal(local.network.diagnose([known]).check_gateway, false);
  const unavailable = Array(10000).fill(missing);
  assert.equal(local.network.diagnose(unavailable).missing, 10000);
  assert.throws(
    () => local.network.diagnose([...unavailable, conflict]),
    /network_window_too_large/,
  );
});

test("Rejects ambiguous provider metadata and raw IPs", () => {
  const body = {
    scale_version: "bands-1",
    assessment_status: "complete",
    categories: [],
    risk_score: 0,
    risk_band: "R0",
    risk: { email: 0, network: 0, behavior: 0, history: 0 },
  };
  const valid = { revision: "v1", status: "matched", network: "example", rules: ["deny"] };
  assert.ok(validDetails({ ...body, infrastructure: valid }));
  for (const value of [
    null,
    {},
    { ...valid, network: "Wrong ID" },
    { ...valid, rules: ["deny", "deny"] },
    { ...valid, status: "unknown" },
    { ...valid, technical: 1 },
    { ...valid, ip: "private" },
  ]) {
    assert.equal(validDetails({ ...body, infrastructure: value }), false);
  }
});
