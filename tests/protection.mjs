import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { validDetails } from "../dist/modules/checks/evidence.js";

test("Keeps automatic recommendations separate from applied actions", () => {
  const { report, badReport, badMeasure } = JSON.parse(
    readFileSync(new URL("./fixtures/sdk/protection-contract.json", import.meta.url)),
  );
  assert.ok(validDetails(report));
  for (const change of badReport) {
    assert.ok(!validDetails({ ...report, ...change }));
  }
  for (const change of badMeasure) {
    const protection = { ...report.protection, ...change };
    assert.ok(!validDetails({ ...report, protection }));
  }
});

test("Validates the closed mail-series schema and consistent outcomes", () => {
  const { series, invalid, empty, partial } = JSON.parse(
    readFileSync(new URL("./fixtures/sdk/mail-series-contract.json", import.meta.url)),
  );
  assert.ok(validDetails({ action: "auth.register", mail_wave: series }));
  assert.ok(!validDetails({ action: "email.send", mail_wave: series }));
  const accept = (mail_wave) => validDetails({ action: "auth.register", mail_wave });
  assert.ok(accept(empty));
  assert.ok(accept({ ...empty, ...partial }));
  assert.ok(!accept({ ...empty, ...partial, seconds: 0 }));
  assert.ok(!accept({ ...empty, scope: "domain" }));
  for (const patch of invalid) {
    assert.ok(!validDetails({ action: "auth.register", mail_wave: { ...series, ...patch } }));
  }
});

test("Does not send another message after code submission", () => {
  const { series, continuation } = JSON.parse(
    readFileSync(new URL("./fixtures/sdk/mail-series-contract.json", import.meta.url)),
  );
  assert.ok(validDetails(continuation));
  const linked = {
    ...continuation,
    protection: { ...continuation.protection, reason: "COORDINATED_SERIES" },
    campaign_reasons: ["REGISTRATION_CORROBORATED"],
  };
  delete linked.mail_wave;
  assert.ok(validDetails(linked));
  assert.ok(!validDetails({ ...linked, campaign_reasons: ["REGISTRATION_SURGE"] }));
  assert.ok(!validDetails({ ...continuation, mail_wave: series }));
  assert.ok(!validDetails({ ...continuation, step: "after_review" }));
  assert.ok(
    !validDetails({
      ...continuation,
      decision: "verify_email",
      protection: { ...continuation.protection, proposed: "verify_email" },
      mail_wave: { ...continuation.mail_wave, proposed: "verify_email" },
    }),
  );
});
