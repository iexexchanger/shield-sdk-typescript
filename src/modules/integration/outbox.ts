import { createHash, randomBytes } from "node:crypto";
import { ShieldError } from "../../error.js";
import { acceptsDocument } from "../../core/protocol/input.js";
import { record, validID } from "../../core/validation/values.js";
import type { EventMessage, EventReceipt } from "../events/types.js";
import { validEvent } from "../events/validation.js";
import type { LocalSQL } from "../exchange/types.js";
import { journalRecord } from "./journal-record.js";

/**
 * Minimal delivery interface accepted by the outbox. Pass the events resource for the
 * credential assigned to the event source.
 */
export interface EventSender {
  /**
   * Deliver the stored event with its original idempotency key. Only a validated matching
   * receipt can complete the outbox entry.
   */
  send(document: EventMessage, key: string): Promise<EventReceipt>;
}

/**
 * Check that a stored event contains the required business identity and
 * still satisfies its event schema. The destination supplies domain and
 * language at send time, so neither field belongs in the persisted job.
 */
export function validQueuedEvent(document: unknown): document is EventMessage {
  if (!record(document)) {
    return false;
  }
  return (
    !("domain" in document || "language" in document) &&
    ["event_id", "type", "action", "policy_version", "occurred_at"].every((key) =>
      Object.hasOwn(document, key),
    ) &&
    acceptsDocument(document, validEvent)
  );
}

/**
 * Claim one event under a fresh lease and finish that same lease after
 * delivery. The replay key is derived from the event identifier, allowing
 * another worker to recover a lost response using identical request bytes.
 */
export async function deliverNext(
  db: LocalSQL,
  project: string,
  client: EventSender,
): Promise<string> {
  if (db.inTransaction !== false) {
    throw new Error("delivery_inside_transaction");
  }
  const lease = randomBytes(16).toString("hex");
  const raw = await db.scalar("SELECT shield_client.claim_event($1,$2)::text", [project, lease]);
  const job = journalRecord(raw);
  if (Object.keys(job).length === 0) {
    return "empty";
  }

  const id = job.event_id;
  if (!validID(id)) {
    throw new TypeError("invalid_journal_result");
  }
  let outcome = "permanent";
  let delay = 0;
  if (validQueuedEvent(job.event) && job.event.event_id === id) {
    try {
      const key = "e_" + createHash("sha256").update(id).digest("hex");
      const receipt = await client.send(job.event, key);
      if (receipt.code === "event_accepted" && receipt.event_id === id) {
        outcome = "accepted";
      }
    } catch (error) {
      if (!(error instanceof ShieldError)) {
        throw error;
      }
      if (error.retryable) {
        outcome = "retry";
        delay = Math.ceil(error.retryAfterMs / 1000);
      }
    }
  }
  return db.scalar("SELECT shield_client.finish_event($1,$2,$3,$4,$5)", [
    project,
    id,
    lease,
    outcome,
    delay,
  ]);
}
