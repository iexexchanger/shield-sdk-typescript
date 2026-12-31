import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { Shield } from "../dist/index.js";

const local = Shield.local();

test("Binds a delivery event to its source, message and original bytes", () => {
  const source = { installation: "main", provider: "relay", secret: randomBytes(32) };
  const time = Math.floor(Date.now() / 1000);
  const timestamp = String(time);
  const document = {
    message_id: "<private-id@unit.example>",
    event_id: "event-01",
    result: "bounce",
    code: "5.1.1",
    occurred_at: time - 20,
  };
  const bytes = Buffer.from(JSON.stringify(document));
  const sign = (body, ts = timestamp) =>
    "v1=" +
    createHmac("sha256", source.secret)
      .update(["shield-delivery-v1", "main", "relay", ts, ""].join("\n"))
      .update(body)
      .digest("hex");
  const signature = sign(bytes);
  const event = local.webhooks.verifyDelivery(source, timestamp, signature, bytes);
  assert.equal(event.message_digest, local.webhooks.messageDigest(source, document.message_id));
  assert.equal(JSON.stringify(event).includes("private-id"), false);
  assert.deepEqual(local.webhooks.verifyDelivery(source, timestamp, signature, bytes), event);
  assert.throws(() =>
    local.webhooks.verifyDelivery({ ...source, provider: "other" }, timestamp, signature, bytes),
  );
  assert.throws(() =>
    local.webhooks.verifyDelivery(
      source,
      timestamp,
      signature,
      Buffer.concat([bytes, Buffer.from(" ")]),
    ),
  );
  const stale = String(time - 302);
  assert.throws(() => local.webhooks.verifyDelivery(source, stale, sign(bytes, stale), bytes));
  for (const invalid of [
    /*
     * JSON.parse rounds this decimal fraction to an integer. Validate its original spelling
     * before conversion to match the PHP implementation.
     */
    bytes
      .toString()
      .replace(String(document.occurred_at), String(document.occurred_at) + ".000001e0"),
    bytes
      .toString()
      .replace(String(document.occurred_at), String(document.occurred_at) + ".000000001"),
    bytes.toString().replace(String(document.occurred_at), String(document.occurred_at) + "e0"),
    JSON.stringify({ ...document, address: "secret" }),
    JSON.stringify({ ...document, code: "2.0.0" }),
    JSON.stringify({ ...document, result: "complaint" }),
    JSON.stringify({ ...document, occurred_at: time + 70 }),
    bytes.toString().replace('{"message_id"', '{"message_id":"twice","message_id"'),
  ]) {
    const raw = Buffer.from(invalid);
    assert.throws(() => local.webhooks.verifyDelivery(source, timestamp, sign(raw), raw));
  }
});
