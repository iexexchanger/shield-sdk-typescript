import { acceptsDocument } from "../dist/core/protocol/input.js";
import { validAssessment, validEmailInspection } from "../dist/modules/checks/validation.js";
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { Shield } from "../dist/index.js";
import { validMailAliases } from "../dist/modules/mail/evidence.js";

const local = Shield.local();

const salt = "a".repeat(32);
const address = "A.b+shop@googlemail.com";

test("Matches PHP and Go mailbox families while isolating projects", () => {
  const vectors = JSON.parse(
    readFileSync(new URL("./fixtures/api/mail-family-vectors.json", import.meta.url)),
  );
  for (const { address, base } of vectors) {
    const email = local.mail.features(address, salt);
    const { family_v2_ref, family_version } = email;
    assert.equal(family_version, "family-v2");
    assert.equal(
      family_v2_ref,
      createHmac("sha256", salt)
        .update("family-v2\0" + base)
        .digest("hex"),
    );
    assert.notEqual(family_v2_ref, local.mail.features(address, "b".repeat(32)).family_v2_ref);
    assert.ok(!Object.hasOwn(email, "family_ref"));
    assert.notEqual(family_v2_ref, email.address_ref);
    assert.ok(!JSON.stringify(email).includes("@"));
    assert.ok(acceptsDocument({ email }, validAssessment));
    assert.ok(acceptsDocument({ email }, validEmailInspection));
  }
});

test("Requires the complete versioned feature set", () => {
  const valid = local.mail.features(address, salt);
  const invalid = [
    { ...valid, family_version: "family-v3" },
    { ...valid, family_v2_ref: "A".repeat(64) },
    { ...valid, address },
  ];
  for (const key of ["domain", "address_ref", "family_version", "family_v2_ref"]) {
    invalid.push({ ...valid, [key]: undefined });
  }
  for (const email of invalid) {
    assert.ok(!acceptsDocument({ email }, validAssessment));
    assert.ok(!acceptsDocument({ email }, validEmailInspection));
  }
});

const aliases = {
  version: "family-v2",
  variants_10m: 2,
  attempts_10m: 3,
  variants_24h: 4,
  status: "observed",
  reason: "MAIL_ALIAS_SERIES",
};

test("Rejects raw addresses and corrupt measurements in analytics", () => {
  assert.ok(validMailAliases(undefined));
  assert.ok(validMailAliases(aliases));
  for (const patch of [
    { attempts_10m: -1 },
    { variants_10m: "2" },
    { variants_24h: 1.5 },
    { status: "unknown" },
    { version: "family-v3" },
    { reason: "unknown" },
    { address },
  ]) {
    assert.ok(!validMailAliases({ ...aliases, ...patch }));
  }
});

test("Sends current features on the first call and validates the response version", async (t) => {
  const config = {
    apiKey: "x".repeat(48),
    baseUrl: "https://api.example/s/" + "f".repeat(64),
    policyVersion: 1,
    mode: "enforce",
  };
  const client = Shield.connect(config);
  const headers = ["2.0", "1.6", "2.0"];
  const history = [];
  t.mock.method(globalThis, "fetch", async (_url, request) => {
    const capability = headers.shift();
    history.push(JSON.parse(request.body).email);
    return Response.json(
      {
        check_id: "id",
        checked_at: "2026-01-01T00:00:00Z",
        policy_version: 1,
        language: "en",
        message: "Done",
        checks: [{ message: "Done", id: "test", status: "passed", reason: "ok", effect: "none" }],
        mail_aliases:
          request.headers["Idempotency-Key"] === "invalid_response"
            ? { ...aliases, status: "unknown" }
            : aliases,
      },
      { headers: capability ? { "X-Shield-Contract": capability } : {} },
    );
  });
  const email = local.mail.features(address, salt);
  const response = await client.checks.email(client.mail.features(address, salt), "check_0");
  assert.deepEqual(response.mail_aliases, aliases);
  assert.deepEqual(history[0], email);
  await assert.rejects(client.checks.email(email, "incompatible"), /invalid_response/);
  await assert.rejects(
    client.checks.email({ domain: "mail.example" }, "invalid_response"),
    /invalid_response/,
  );
});

test("Keeps the public receipt independent of mailbox grouping", async () => {
  const email = local.mail.features(address, salt);
  const receipt = await local.mail.accept(
    address,
    salt,
    "support",
    "mail",
    "ticket",
    async (job) => {
      assert.equal(job.family_version, "family-v2");
      assert.equal(job.family_v2_ref, email.family_v2_ref);
      assert.ok(!JSON.stringify(job).includes("@"));
    },
    "en",
  );
  assert.deepEqual(receipt, local.mail.receipt());
});

test("Checks series boundaries and permitted fields before returning a report", () => {
  const features = JSON.parse(
    readFileSync(new URL("./fixtures/sdk/alias-window-contract.json", import.meta.url)),
  );
  for (const reason of ["MAIL_ALIAS_DISTRIBUTED", "MAIL_ALIAS_SLOW"]) {
    const payload = { ...aliases, reason, features, coverage: "exact" };
    assert.ok(validMailAliases(payload));
    for (const bad of [
      { new_variants_10m: -1 },
      { velocity_bp: -10001 },
      { address },
      { at: "today" },
    ]) {
      assert.ok(!validMailAliases({ ...payload, features: { ...features, ...bad } }));
    }
  }
});

test("Accepts only current mail policies assigned to this worker", async (t) => {
  const profile = JSON.parse(
    readFileSync(new URL("./fixtures/sdk/node-policy-contract.json", import.meta.url)),
  );
  const policy = { ...profile, expires_at: new Date(Date.now() + 120000).toISOString() };
  const ack = { acknowledged: true, version: profile.version, node_ref: profile.node_ref };
  const responses = [
    policy,
    ack,
    { ...ack, version: 8 },
    { ...policy, node_ref: "other" },
    { ...policy, expires_at: "2020-01-01T00:00:00Z" },
  ];
  t.mock.method(globalThis, "fetch", async (_url, request) => {
    const body = JSON.parse(request.body);
    assert.ok(!("policy_version" in body));
    assert.equal(body.node_ref, profile.node_ref);
    return Response.json(responses.shift(), { headers: { "X-Shield-Contract": "2.0" } });
  });
  const client = Shield.connect({
    apiKey: "x".repeat(48),
    baseUrl: "https://api.example/s/" + "f".repeat(64),
    policyVersion: 1,
    mode: "enforce",
  });
  const received = await client.mail.policy(profile.node_ref, "get");
  assert.deepEqual(received, policy);
  await client.mail.acknowledge(received, "ack");
  await assert.rejects(client.mail.acknowledge(received, "wrong"), /invalid_ack/);
  await assert.rejects(client.mail.policy(profile.node_ref, "other"), /invalid_response/);
  await assert.rejects(client.mail.policy(profile.node_ref, "expired"), /expired/);
});
