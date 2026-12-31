import { acceptsDocument } from "../dist/core/protocol/input.js";
import { validEvent } from "../dist/modules/events/validation.js";
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { Shield } from "../dist/index.js";

const local = Shield.local();

test("Separates delivery status from sender-specific labels", () => {
  const cases = JSON.parse(readFileSync(new URL("./fixtures/sdk/delivery-contract.json", import.meta.url)));
  const accepts = (fields) => acceptsDocument(fields, validEvent);
  for (const [code, category] of Object.entries(cases.codes)) {
    const event = { type: "email.bounced", ...local.mail.bounce(code) };
    assert.equal(event.delivery_category, category);
    assert.ok(accepts(event));
  }
  for (const code of cases.invalid) {
    assert.throws(() => local.mail.bounce(code));
    assert.ok(!accepts({ type: "email.bounced", delivery_status: code }));
  }
  for (const event of cases.rejected_events) {
    assert.ok(!accepts(event));
  }
  const route = local.mail.deliveryReferences("a".repeat(32), "site", "mta", "version1");
  assert.ok(accepts({ type: "email.sent", ...route }));
  assert.notDeepEqual(
    route,
    local.mail.deliveryReferences("a".repeat(32), "other", "mta", "version1"),
  );
});
