import { acceptsDocument } from "../dist/core/protocol/input.js";
import { validIpInspection, validEmailInspection } from "../dist/modules/checks/validation.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Shield, ShieldError } from "../dist/index.js";

test("Raw address length counts Unicode code points and rejects invalid sequences", () => {
  const suffix = "@example.test";
  const boundary = "📨".repeat(4096 - suffix.length) + suffix;
  const valid = (address) => acceptsDocument({ email: { address } }, validEmailInspection);

  assert.equal(valid(boundary), true);
  for (const address of ["", "a" + boundary, "\ud800" + suffix, "\udc00" + suffix]) {
    assert.equal(valid(address), false);
  }
});

test("An explicitly empty client IP is not a usable network observation", () => {
  assert.equal(acceptsDocument({ network: { ip: "" } }, validIpInspection), false);
  assert.equal(acceptsDocument({ network: { ip: "8.8.8.8" } }, validIpInspection), true);
});

test("Reject an invalid bound domain or explicit null budget at configuration time", () => {
  const connection = {
    baseUrl: "https://api.example/s/" + "a".repeat(64),
    apiKey: "k".repeat(48),
    mode: "enforce",
    policyVersion: 1,
  };

  for (const override of [
    { domain: "name@example.org" },
    { domain: "" },
    { domain: { toJSON: () => "example.org" } },
    { maxRetries: null },
    { deadlineMs: null },
  ]) {
    assert.throws(
      () => Shield.connect({ ...connection, ...override }),
      (error) => error instanceof ShieldError && error.message === "invalid_configuration",
    );
  }
});
