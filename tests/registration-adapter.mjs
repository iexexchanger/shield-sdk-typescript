import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { Shield } from "../dist/index.js";

const local = Shield.local();

const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/sdk/registration-adapter.json", import.meta.url)),
);
const sessions = local.registration.session("x".repeat(32), "shop", "signup", "web");
const secret = "z".repeat(32);
const address = "User.99+test@gmail.com";

test("Prefers a more specific subnet and rejects duplicate ranges", () => {
  const ranges = [
    { prefix: "8.8.0.0/16", category: "hosting" },
    { prefix: "8.8.8.0/24", category: "corporate" },
    { prefix: "2606:4700::/32", category: "proxy" },
  ];
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const snapshot = local.network.directory(ranges, "local_7", expires);
  assert.equal(snapshot("8.8.8.8").category, "corporate");
  assert.equal(snapshot("1.2.3.4"), null);
  assert.equal(snapshot("2606:4700:4700::1111").category, "proxy");
  assert.throws(() => local.network.directory([...ranges, ...ranges], "local_7", expires));
});

test("Matches PHP registration evidence using only server-measured fields", () => {
  const directory = (ip) => {
    assert.equal(ip, "8.8.8.8");
    return { category: "hosting", version: "v1", observed_at: Math.floor(Date.now() / 1000) - 30 };
  };
  const adapter = local.registration.adapter(sessions, secret, "shop", ["10.0.0.0/8"], directory);
  const { request } = adapter.capture(
    fixture.proof,
    address,
    "web",
    "10.0.0.1",
    "1.2.3.4, 8.8.8.8, 10.0.0.5",
    {
      form_duration_ms: 1520,
      session_age_seconds: 0,
      steps: [
        ["open", 0],
        ["submit", 1520],
      ],
      previous_attempts: 0,
      verified: true,
      actor: { automated: true },
      cookie: "not-sent",
    },
  );
  assert.equal(request.attempt_id, fixture.attempt);
  assert.equal(request.email.address_ref, fixture.mail);
  assert.equal(request.registration.sequence_ref, fixture.sequence);
  assert.equal(request.network.ip_ref, fixture.ip);
  assert.equal(request.network.prefix_ref, fixture.prefix);
  assert.equal(request.network.category, "hosting");
  assert.equal(request.behavior.previous_attempts, 0);
  assert.doesNotMatch(
    JSON.stringify(request),
    /8\.8\.8\.8|@|verified|automated|diagnostics|cookie|not-sent/,
  );
  for (const peer of [...fixture.non_public, null]) {
    const capture = adapter.capture(fixture.proof, address, "web", peer);
    assert.equal(capture.request.network, undefined);
    assert.equal(capture.diagnostics.origin, "unavailable");
  }
});

test("Discards stale categories without falling back to a raw IP", () => {
  const capture = (reader) =>
    local.registration
      .adapter(sessions, secret, "shop", [], reader)
      .capture(fixture.proof, address, "web", "8.8.8.8");
  const missing = capture(() => null);
  assert.equal(missing.diagnostics.category, "no_match");
  assert.equal(missing.request.network.category, undefined);
  for (const record of [undefined, false, [], "invalid"]) {
    const invalid = capture(() => record);
    assert.equal(invalid.diagnostics.reason, "directory_unknown");
    assert.equal(invalid.request.network.category, undefined);
  }
  const old = capture(() => ({
    category: "proxy",
    version: "v1",
    observed_at: Math.floor(Date.now() / 1000) - 301,
  }));
  assert.equal(old.diagnostics.category, "stale");
  assert.equal(old.request.network.category, undefined);
  assert.equal(old.request.network.ip, undefined);
  assert.equal(old.request.network.ip_ref, fixture.ip);
  const failed = capture(() => {
    throw new Error("unavailable");
  });
  assert.equal(failed.diagnostics.reason, "directory_unavailable");
  assert.equal(failed.request.network.ip_ref, fixture.ip);
  const raw = local.registration.adapter(sessions, secret, "shop", [], null, true);
  for (const peer of fixture.public) {
    const observed = raw.capture(fixture.proof, address, "web", peer);
    assert.equal(observed.request.network.ip, peer.replace(/^::ffff:/, ""));
  }
  const ipv6 = "2606:4700:4700::1111";
  assert.deepEqual(raw.capture(fixture.proof, address, "web", ipv6, "fake").request.network, {
    ip: ipv6,
  });
  assert.throws(() => local.registration.adapter(sessions, secret, "other"));
  assert.throws(() => local.registration.adapter(sessions, secret, "shop", [], () => null, true));
});
