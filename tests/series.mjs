import { acceptsDocument } from "../dist/core/protocol/input.js";
import { validAssessment } from "../dist/modules/checks/validation.js";
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { Shield } from "../dist/index.js";

const local = Shield.local();

test("Matches the private mail-series pattern used by PHP and Go", () => {
  const { cases, salt } = JSON.parse(
    readFileSync(new URL("./fixtures/sdk/series-contract.json", import.meta.url)),
  );
  for (const [address, expected] of cases) {
    const email = local.mail.features(address, salt);
    assert.equal(email.name_pattern, expected || undefined);
    assert.ok(acceptsDocument({ email }, validAssessment));
    assert.ok(!JSON.stringify(email).includes("@"));
  }
});
