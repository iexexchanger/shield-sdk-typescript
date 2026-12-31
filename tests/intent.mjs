import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { Shield } from "../dist/index.js";

const local = Shield.local();

const data = JSON.parse(readFileSync(new URL("./fixtures/sdk/intent-contract.json", import.meta.url)));

test("Shares a reservation intent across channels and detects changed terms", async () => {
  const a = local.exchange.reserve(data.terms, data.secret);
  assert.equal(a.fields().attempt_id, data.attempt);
  assert.equal(a.fields().exchange.operation_ref, data.reference);
  const text = JSON.stringify(a.fields());
  for (const field of ["actor", "recipient", "units", "quote"]) {
    assert.ok(!text.includes('"' + data.terms[field] + '"'));
    const changed = { ...data.terms, [field]: "123" };
    assert.notEqual(local.exchange.reserve(changed, data.secret).fields().attempt_id, data.attempt);
  }
  assert.throws(() => local.exchange.reserve({ ...data.terms, units: "0.5" }, data.secret));
  assert.throws(() => local.exchange.reserve(data.terms, "short"));
  const report = {
    mode: "enforce",
    action: "exchange.create",
    attempt_id: data.attempt,
    flow_id: data.reference,
    expires_at: new Date(Date.now() + 15000).toISOString(),
    decision: "verify_email",
  };
  assert.equal(a.admission(report), "quote");
  assert.equal(a.admission({ ...report, decision: "block" }), "deny");
  assert.equal(a.admission({ ...report, decision: "allow" }), "hold");
  assert.equal(a.admission({ ...report, decision: "allow", flow_id: "other" }), "deny");
  assert.equal(
    a.admission({ ...report, mode: "shadow", expires_at: "2020-01-01T00:00:00Z" }),
    "deny",
  );
  assert.equal(local.exchange.failureAction("defer", "timeout"), "wait");
  assert.equal(local.exchange.failureAction("deny", "quota"), "deny");
  assert.equal(local.exchange.failureAction("defer", "untrusted"), "deny");
});
