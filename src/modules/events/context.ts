import { outcomeSources, validAccountOutcome } from "../registration/context.js";
import { instant, record, validCounters } from "../../core/validation/values.js";

/**
 * A reconciliation event summarizes a closed window. Fields identifying
 * one customer attempt cannot appear beside the aggregate counters.
 */
const headerFields = new Set([
  "type",
  "schema_version",
  "sdk_version",
  "event_source",
  "event_id",
  "domain",
  "action",
  "policy_version",
  "occurred_at",
  "route_code",
  "stream_ref",
  "sequence",
  "window",
  "language",
]);
/**
 * Required counts shared by the journal's hourly read and the service's
 * event schema. Emit zero explicitly when no action reached a given stage.
 */
export const windowCounters = [
  "attempts",
  "submitted",
  "technical_errors",
  "retries",
  "applied",
  "completed",
] as const;

/**
 * A counter set belongs to exactly one channel and one reporting hour.
 * No other dimensions can be merged into the same window.
 */
const allowed = new Set(["starts_at", "channel", ...windowCounters]);

/**
 * A window is a reconciliation summary rather than a business outcome. Check its aggregate
 * fields and time boundaries separately from single-operation events.
 */
function validWindow(event: Record<string, unknown>): boolean {
  const values = event.window;
  if (!record(values)) {
    return false;
  }
  if (
    event.event_source !== "backend" ||
    Object.keys(event).some((key) => !headerFields.has(key))
  ) {
    return false;
  }
  for (const key of ["event_id", "policy_version", "stream_ref", "route_code", "sdk_version"]) {
    if (!Object.hasOwn(event, key)) {
      return false;
    }
  }
  if (Object.keys(values).some((key) => !allowed.has(key))) {
    return false;
  }
  if (
    typeof values.channel !== "string" ||
    !["web", "mobile", "mini_app", "telegram", "api"].includes(values.channel)
  ) {
    return false;
  }
  const start = instant(values.starts_at);
  const hours = (instant(event.occurred_at) - start) / 3_600_000;
  if (
    !Number.isFinite(hours) ||
    hours < 1 ||
    hours > 31 * 24 ||
    start % 3_600_000 !== 0 ||
    typeof values.starts_at !== "string" ||
    /\.\d*[1-9]/.test(values.starts_at)
  ) {
    return false;
  }
  if (!validCounters(values, windowCounters, 10_000_000)) {
    return false;
  }
  return (
    values.submitted <= values.attempts &&
    Math.max(values.applied, values.completed, values.technical_errors) <= values.submitted
  );
}

/**
 * Validate the combination of declared origin, route and account context. Source labels
 * alone cannot establish permission to deliver an event.
 */
export function validEventContext(event: Record<string, unknown>): boolean {
  const type = event.type;
  if ("stream_ref" in event !== "sequence" in event) {
    return false;
  }
  if ((type === "integration.window") !== "window" in event) {
    return false;
  }
  const hasMetadata = ["stream_ref", "evidence_ref", "event_source", "window"].some((key) =>
    Object.hasOwn(event, key),
  );
  if (hasMetadata && event.schema_version !== 1) {
    return false;
  }
  /*
   * Account creation and enforcement are independent facts. An account receipt cannot stand
   * in for proof that the application applied a particular decision.
   */
  if (type === "account.created") {
    const unrelated = [
      "message_ref",
      "applied_decision",
      "account_created",
      "order_created",
      "reserve_held",
    ];
    if (event.action !== "auth.register" || unrelated.some((name) => name in event)) {
      return false;
    }
  }
  if (
    "account_ref" in event &&
    (type !== "account.created" || event.action !== "auth.register" || event.schema_version !== 1)
  ) {
    return false;
  }
  const source = typeof type === "string" ? outcomeSources.get(type) : undefined;
  if (source) {
    return validAccountOutcome(event, source);
  }
  if (type === "integration.window") {
    return validWindow(event);
  }

  switch (event.event_source) {
    case undefined:
    case "backend":
      return true;
    case "delivery":
      return type === "email.delivered" || type === "email.bounced" || type === "email.complaint";
    case "payment":
      return (
        type === "exchange.paid" || type === "exchange.completed" || type === "exchange.cancelled"
      );
    case "operator":
      return type === "local.denied" || type === "decision.applied";
    default:
      return false;
  }
}
