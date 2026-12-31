import { createHmac, timingSafeEqual } from "node:crypto";
import { uniqueFields } from "../../core/protocol/json.js";

import type { SubscriptionChallenge, WebhookEvent, WebhookEnvelope } from "./types.js";

/**
 * Authenticate raw bytes and exactly one value per required header. Persist the event and
 * identifier atomically in accept, returning false for a duplicate and throwing on a
 * storage failure.
 */
export async function receiveWebhook(
  envelope: WebhookEnvelope,
  accept: (eventId: string, event: WebhookEvent) => Promise<boolean>,
): Promise<WebhookEvent | null> {
  const { secret, timestamp, eventId, signature, body, project } = envelope;
  const now = Math.floor(Date.now() / 1000);
  if (
    typeof secret !== "string" ||
    typeof timestamp !== "string" ||
    typeof eventId !== "string" ||
    typeof signature !== "string" ||
    !/^[a-f0-9]{64}$/.test(secret) ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(eventId) ||
    !/^[1-9][0-9]{9}$/.test(timestamp) ||
    Math.abs(now - Number(timestamp)) > 300 ||
    !/^sha256=[a-f0-9]{64}$/.test(signature) ||
    !(body instanceof Uint8Array) ||
    body.length > 16384
  ) {
    throw new Error("invalid_webhook");
  }

  /*
   * The caller can mutate its buffer while accept is awaiting storage. Take a private byte
   * snapshot before verifying or reading the event.
   */
  const snapshot = Buffer.from(body);
  const expected = createHmac("sha256", secret)
    .update(timestamp + "." + eventId + ".")
    .update(snapshot)
    .digest();
  if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex"))) {
    throw new Error("invalid_webhook");
  }

  const event = Object.freeze(decodeEvent(snapshot, project));
  const accepted = await accept(eventId, event);
  if (typeof accepted !== "boolean") {
    throw new Error("invalid_webhook_storage_result");
  }
  return accepted ? event : null;
}

/**
 * Build the ownership confirmation for the validated challenge. Do not acknowledge a
 * challenge with a token from another queued event.
 */
export function confirmWebhook(event: SubscriptionChallenge) {
  const snapshot = { ...event };
  if (!validOwnership(snapshot)) {
    throw new Error("invalid_webhook");
  }
  return { challenge: snapshot.challenge, idempotent: true };
}

/**
 * Decode an authenticated webhook using the closed event schema. Reject mismatched project
 * IDs and ambiguous numeric values before persistence.
 */
function decodeEvent(body: Uint8Array, project: number): WebhookEvent {
  let event: WebhookEvent;
  try {
    const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body);
    if (!uniqueFields(raw)) {
      throw new Error("invalid_webhook");
    }
    event = JSON.parse(raw);
  } catch {
    throw new Error("invalid_webhook");
  }
  if (
    !Number.isSafeInteger(project) ||
    project < 1 ||
    event?.schema !== 2 ||
    event.project_id !== project
  ) {
    throw new Error("invalid_webhook");
  }
  if (validOwnership(event)) {
    return event;
  }
  if (
    event.type === "quota.threshold" &&
    Object.keys(event).length === 7 &&
    typeof event.month === "string" &&
    /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(event.month) &&
    Number.isSafeInteger(event.threshold) &&
    event.threshold > 0 &&
    event.threshold <= 100 &&
    Number.isSafeInteger(event.units) &&
    event.units >= 0 &&
    Number.isSafeInteger(event.monthly_quota) &&
    event.monthly_quota > 0
  ) {
    return event;
  }
  throw new Error("invalid_webhook");
}

/**
 * Reuse the same structure check for receipt and acknowledgment because a queued event may
 * come from untyped JavaScript. This check never replaces signature verification on
 * ingress.
 */
function validOwnership(event: WebhookEvent): event is SubscriptionChallenge {
  return (
    event?.schema === 2 &&
    event.type === "subscription.verify" &&
    Number.isSafeInteger(event.project_id) &&
    event.project_id > 0 &&
    Object.keys(event).length === 4 &&
    typeof event.challenge === "string" &&
    /^[a-f0-9]{32}$/.test(event.challenge)
  );
}
