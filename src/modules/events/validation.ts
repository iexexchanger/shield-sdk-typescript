import { type JsonObject, validID, record } from "../../core/validation/values.js";
import {
  actionFields,
  choice,
  flag,
  fingerprint,
  integer,
  matches,
} from "../../core/validation/schema.js";
import { validDecision } from "../../core/validation/vocabulary.js";
import { validRoute } from "../../core/protocol/routes.js";
import { validDelivery } from "../mail/delivery.js";
import { outcomeTypes } from "./outcome.js";
import { validEventContext } from "./context.js";

/**
 * Route-specific delivery rules verify the vocabulary and pairings of these
 * values. Reject non-string representations before applying those checks.
 */
function textField(value: unknown): boolean {
  return typeof value === "string";
}

/**
 * Only protocol fields can be committed to the outbox. The exact set that
 * may appear together depends on the event source and recorded outcome.
 */
const eventFields = {
  ...actionFields,
  type: choice(...outcomeTypes, "integration.window"),
  event_source: choice("backend", "payment", "delivery", "operator"),
  stream_ref: validID,
  sequence: integer(1),
  evidence_ref: fingerprint,
  account_ref: fingerprint,
  window: record,
  event_id: validID,
  assessment_id: validID,
  applied_decision: validDecision,
  message_ref: validID,
  order_created: flag,
  account_created: flag,
  reserve_held: flag,
  delivery_status: textField,
  delivery_category: textField,
  sender_ref: textField,
  template_ref: textField,
};

/**
 * Apply identical checks on initial submission and replay after a worker
 * restart. A valid receipt is still required before completing delivery.
 */
export function validEvent(event: JsonObject): boolean {
  return (
    matches(event, eventFields) &&
    validRoute(event) &&
    validDelivery(event) &&
    validEventContext(event)
  );
}
