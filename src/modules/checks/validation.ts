import { type JsonObject, record, validID } from "../../core/validation/values.js";
import {
  actionFields,
  choice,
  flag,
  integer,
  matches,
  projectFields,
} from "../../core/validation/schema.js";
import { validRoute } from "../../core/protocol/routes.js";
import { validMailbox } from "../mail/input.js";
import { addressLiteral, validNetwork } from "../network/input.js";
import { validOrder } from "../exchange/validation.js";
import { validRegistration } from "../registration/context.js";

/**
 * Keep account and session identity separate from customer-supplied fields.
 * A guest can be identified by a transient session allocated by the site.
 */
const actorFields = {
  type: choice("guest", "new", "user", "customer", "partner"),
  session_ref: validID,
  user_ref: validID,
  automated: flag,
  account_age_days: integer(0, 36500),
};

/**
 * Only aggregate server measurements can enter the behavior section. The
 * client preserves observed zero values and omits unavailable observations.
 */
const behaviorFields = {
  form_duration_ms: integer(0, 86400000),
  session_age_seconds: integer(0, 31536000),
  previous_attempts: integer(0, 1000000),
  completed_orders: integer(0, 1000000),
  unpaid_orders: integer(0, 1000000),
};

/**
 * The server expects both the kind of actor and an identifier. The type
 * alone would not bind subsequent requests to the same session or account.
 */
function validActor(value: unknown): boolean {
  return (
    matches(value, actorFields) &&
    "type" in value &&
    ("session_ref" in value || "user_ref" in value)
  );
}

/**
 * A missing section represents unavailable evidence. Requiring one measured
 * count keeps an empty object from being mistaken for a completed observation.
 */
function validBehavior(value: unknown): boolean {
  return matches(value, behaviorFields) && Object.keys(value).length > 0;
}

/**
 * Each feature owns the rules for its signal group. This schema binds those
 * checks to the business context and rejects any unrecognized top-level data.
 */
const assessmentFields = {
  ...actionFields,
  step: choice("initial", "after_email", "after_review"),
  channel: choice("web", "api", "mobile", "mini_app", "telegram"),
  previous_assessment_id: validID,
  approval_id: validID,
  transition_ref: validID,
  actor: validActor,
  network: validNetwork,
  email: validMailbox,
  exchange: validOrder,
  behavior: validBehavior,
  registration: record,
};

/**
 * Require the subject of the selected action even on replay. An exchange
 * without a visitor signal can only check the unpaid-order counter. Preserve
 * zero as a measurement and distinguish it from an unavailable counter.
 */
function validSubject(input: JsonObject): boolean {
  const { action, email, network, exchange } = input;
  const visitor = record(email) || (record(network) && ("ip" in network || "ip_ref" in network));
  if (action !== "exchange.create") {
    return exchange === undefined && (action === "email.send" ? record(email) : visitor);
  }
  if (exchange === undefined) {
    return visitor;
  }
  if (!record(exchange)) {
    return false;
  }
  const measured = "active_unpaid_count" in exchange;
  const unavailable = exchange.unpaid_unavailable === true;
  return visitor || measured || unavailable;
}

/**
 * The first assessment cannot reference an earlier decision. Verification
 * and manual approval each require their own evidence and a prior assessment.
 */
function validStep(input: JsonObject): boolean {
  const { step = "initial", previous_assessment_id, approval_id, email } = input;
  if ((step === "initial") !== (previous_assessment_id === undefined)) {
    return false;
  }
  if ((step === "after_review") !== (approval_id !== undefined)) {
    return false;
  }
  return step !== "after_email" || (record(email) && email.verified === true);
}

/**
 * Local preparation can validate an individual signal group. Once the
 * connection applies a policy revision, the complete binding is mandatory.
 * Only an initial attempt can present a one-time transition ticket.
 */
export function validAssessment(input: JsonObject): boolean {
  if (!matches(input, assessmentFields) || !validRoute(input) || !validStep(input)) {
    return false;
  }
  if ("transition_ref" in input && (input.step ?? "initial") !== "initial") {
    return false;
  }
  if ("policy_version" in input) {
    const required = ["action", "actor", "attempt_id", "flow_id", "channel", "occurred_at"];
    if (!required.every((key) => Object.hasOwn(input, key))) {
      return false;
    }
  }
  return (
    (!("action" in input) || validSubject(input)) &&
    (!("registration" in input) || validRegistration(input))
  );
}

/**
 * A standalone IP inspection accepts exactly one literal. Derived references
 * and provider observations can only accompany a full business assessment.
 */
export function validIpInspection(input: JsonObject): boolean {
  return (
    matches(input, { ...projectFields, network: record }) &&
    matches(input.network, { ip: addressLiteral }) &&
    "ip" in input.network
  );
}

/**
 * Standalone mail inspection allows the domain without an address reference.
 * An ownership assertion belongs to the assessment that consumes it.
 */
export function validEmailInspection(input: JsonObject): boolean {
  return matches(input, { ...projectFields, email: record }) && validMailbox(input.email, true);
}
