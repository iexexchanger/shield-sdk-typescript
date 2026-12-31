import { test } from "node:test";
import assert from "node:assert/strict";
import { Shield } from "../dist/index.js";

const local = Shield.local();

test("Mail policy requires an exact provider registry entry", () => {
  const policy = {
    enabled: true,
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    version: 1,
    node_ref: "sender",
    paused_providers: [],
  };
  assert.equal(local.mail.isPolicyActive(policy, "GMAIL.COM"), true);
  assert.equal(
    local.mail.isPolicyActive({ ...policy, paused_providers: ["google"] }, "googlemail.com"),
    false,
  );
  for (const domain of ["unlisted.example", "constructor", "__proto__"]) {
    assert.equal(local.mail.isPolicyActive(policy, domain), false);
  }
});
