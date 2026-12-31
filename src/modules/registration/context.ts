import { fingerprint } from "../../core/validation/schema.js";
import { record, validID } from "../../core/validation/values.js";

/**
 * Supported registration entry points selected by the application. Keep these identifiers
 * stable when the site changes a form's display name.
 */
export const entries = ["web", "app", "oauth", "invitation", "partner", "exchange"] as const;

/**
 * First privileges requiring a separate policy decision. Completing the signup flow does
 * not grant one of these benefits by implication.
 */
export const benefits = ["trial", "bonus", "invite", "reserve", "bulk_mail", "upgrade"] as const;

/**
 * Bind account lifecycle events to their expected evidence sources. Verify the origin
 * before accepting the event into the journal.
 */
export const outcomeSources = new Map<string, string>([
  ["account.activated", "backend"],
  ["account.useful", "backend"],
  ["privilege.granted", "backend"],
  ["account.abuse", "operator"],
  ["account.reversed", "operator"],
] as const);

/**
 * Validate only the predefined server-selected fields for a registration. Reject
 * additional form properties so private input cannot hitch a ride in a context object.
 */
export function validRegistration(fields: Record<string, unknown>): boolean {
  const value = fields.registration;
  if (
    !record(value) ||
    fields.action !== "auth.register" ||
    fields.schema_version !== 1 ||
    !fields.route_code ||
    !fields.attempt_id ||
    !fields.flow_id ||
    !fields.channel ||
    !fields.occurred_at
  ) {
    return false;
  }
  const actor = fields.actor;
  if (
    !record(actor) ||
    !("type" in actor) ||
    (!("session_ref" in actor) && !("user_ref" in actor))
  ) {
    return false;
  }
  const item = value;
  if (!entries.some((entry) => item.entry === entry)) {
    return false;
  }
  for (const key of ["sequence_ref", "target_ref"]) {
    const ref = item[key];
    if (key in item && !fingerprint(ref)) {
      return false;
    }
  }
  const keys = ["entry", "stage", "sequence_ref"];
  if (item.stage === "privilege") {
    /*
     * A signup can precede collection of the mailbox. A later privilege
     * request must match the original recipient and account together.
     */
    if (!record(fields.email) || !("user_ref" in actor)) {
      return false;
    }
    if (
      !fingerprint(actor.user_ref) ||
      !benefits.some((value) => value === item.benefit) ||
      !validID(item.origin_attempt_id) ||
      item.origin_attempt_id === fields.attempt_id
    ) {
      return false;
    }
    keys.push("benefit", "target_ref", "origin_attempt_id");
  } else if (item.stage !== "signup") {
    return false;
  }
  return Object.keys(item).every((key) => keys.includes(key));
}

/**
 * Verify that the account event is consistent with its originating operation. The receiver
 * remains responsible for authenticating the underlying evidence.
 */
export function validAccountOutcome(event: Record<string, unknown>, source: string): boolean {
  const required = [
    "type",
    "action",
    "schema_version",
    "sdk_version",
    "route_code",
    "policy_version",
    "stream_ref",
    "sequence",
    "event_source",
    "evidence_ref",
    "occurred_at",
    "event_id",
    "assessment_id",
    "flow_id",
    "attempt_id",
  ];
  return (
    required.every((key) => Object.hasOwn(event, key)) &&
    Object.keys(event).every(
      (key) => required.includes(key) || key === "domain" || key === "language",
    ) &&
    event.action === "auth.register" &&
    event.event_source === source
  );
}
