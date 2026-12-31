import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { Shield } from "../dist/index.js";

const local = Shield.local();

test("Requires an authorized event and source combination", () => {
  const roles = JSON.parse(readFileSync(new URL("./fixtures/sdk/site-roles.json", import.meta.url)));
  for (const [source, allowed] of Object.entries(roles)) {
    for (const type of Object.values(roles).flat()) {
      const scopes = allowed.includes(type) ? ["events." + source] : [];
      if (type === "local.denied" && scopes.length) scopes.push("local.denied");
      assert.deepEqual(
        local.diagnostics.scopes({ schema_version: 1, event_source: source, type }),
        scopes,
      );
    }
  }
  assert.deepEqual(local.diagnostics.scopes({ type: "email.sent" }), []);
  assert.deepEqual(
    local.diagnostics.scopes({
      schema_version: 1,
      event_source: "constructor",
      type: "email.sent",
    }),
    [],
  );
});

test("Derives a site session without scripts or a permanent fingerprint", () => {
  const key = "k".repeat(32);
  const signal = (approved, now) =>
    local.diagnostics.session(approved, key, "alpha", "server_session_01", 100, now);
  assert.equal(signal(false, 110), null);
  assert.equal(signal(true, 99), null);
  assert.equal(signal(true, 400), null);
  assert.equal(
    signal(true, 399),
    createHmac("sha256", key)
      .update(["session-v1", "alpha", "server_session_01", "100"].join("\0"))
      .digest("hex"),
  );
});
