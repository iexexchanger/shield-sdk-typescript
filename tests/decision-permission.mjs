import assert from "node:assert/strict";
import { test } from "node:test";
import { Shield } from "../dist/index.js";

const local = Shield.local();

test("Recheck the SDK decision at commit time in either policy mode", () => {
  const before = new Date("2026-01-01T00:59:59.999Z");
  const expires = new Date("2026-01-01T01:00:00.000Z");
  const report = { mode: "enforce", expires_at: expires.toISOString(), decision: "allow" };

  assert.equal(local.checks.permits(report, before), true);
  assert.equal(local.checks.permits(report, expires), false);
  for (const decision of ["limit", "verify_email", "review", "block"]) {
    const enforced = { ...report, decision };
    const shadow = { ...enforced, mode: "shadow" };
    assert.equal(local.checks.permits(enforced, before), false);
    assert.equal(local.checks.permits(shadow, before), true);
    assert.equal(local.checks.permits(shadow, expires), false);
  }

  assert.equal(local.checks.permits({ ...report, mode: "unknown" }, before), false);
  assert.equal(
    local.checks.permits({ ...report, mode: "shadow", decision: "unknown" }, before),
    false,
  );
  assert.equal(
    local.checks.permits({ ...report, expires_at: "2026-02-30T00:00:00Z" }, before),
    false,
  );
  assert.equal(local.checks.permits(report, new Date(NaN)), false);
});
