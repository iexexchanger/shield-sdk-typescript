import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { Shield } from "../dist/index.js";

const local = Shield.local();

const secret = randomBytes(32).toString("hex");
const challenge = randomBytes(16).toString("hex");
const body = JSON.stringify({ type: "subscription.verify", schema: 2, project_id: 42, challenge });

function sign(raw, offset = 0) {
  const timestamp = String(Math.floor(Date.now() / 1000) + offset);
  const eventId = randomUUID();
  const mac = createHmac("sha256", secret)
    .update(timestamp + "." + eventId + "." + raw)
    .digest("hex");
  return {
    secret,
    project: 42,
    timestamp,
    eventId,
    body: Buffer.from(raw),
    signature: "sha256=" + mac,
  };
}

test("Confirms ownership, records quota events and handles local replay", async () => {
  const seen = new Set();
  const accept = async (id) => {
    if (seen.has(id)) {
      return false;
    }
    seen.add(id);
    return true;
  };
  const input = sign(body);
  const event = await local.webhooks.receive(input, accept);
  assert.deepEqual(local.webhooks.confirmation(event), { challenge, idempotent: true });
  assert.equal(await local.webhooks.receive(input, accept), null);
  const data = {
    type: "quota.threshold",
    schema: 2,
    project_id: 42,
    month: "2026-12",
    threshold: 80,
    units: 81,
    monthly_quota: 100,
  };
  assert.deepEqual(await local.webhooks.receive(sign(JSON.stringify(data)), accept), data);
  assert.equal(seen.size, 2);
});

test("Rejects changed bytes, project, timestamp and duplicates before persistence", async () => {
  const input = sign(body);
  for (const item of [
    { ...input, body: Buffer.from(body + " ") },
    { ...input, eventId: randomUUID() },
    { ...input, project: 43 },
    { ...input, timestamp: [input.timestamp] },
    { ...input, eventId: [input.eventId] },
    { ...input, signature: "sha256=" + "a".repeat(64) },
    sign(body, -305),
    sign(body, 305),
    sign(body.replace('"schema":2', '"schema":1,"schema":2')),
  ]) {
    await assert.rejects(
      local.webhooks.receive(item, async () => assert.fail()),
      /invalid_webhook/,
    );
  }
});

test("Requires the correct project and single-use challenge in an ownership reply", () => {
  for (const fields of [
    { project_id: 0 },
    { project_id: Number.MAX_SAFE_INTEGER + 1 },
    { schema: 1 },
    { challenge: [challenge] },
    { type: "quota.threshold" },
  ]) {
    assert.throws(
      () => local.webhooks.confirmation({ ...JSON.parse(body), ...fields }),
      /invalid_webhook/,
    );
  }
});
