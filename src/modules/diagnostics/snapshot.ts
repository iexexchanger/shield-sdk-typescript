import { record, validCounters } from "../../core/validation/values.js";

/**
 * Each operation has a closed diagnostic vocabulary. Unrecognized properties could expose
 * raw form data and must not be forwarded.
 */
const actions = ["auth.register", "exchange.create", "email.send", "auth.privilege"] as const;

/**
 * Every route reports the entire reconciliation sequence, including
 * explicit zeros for stages that did not occur during this window.
 */
const counters = [
  "entries",
  "uncovered_entries",
  "attempts",
  "assessed",
  "local_denials",
  "missing_checks",
  "late_checks",
  "missing_ack",
  "ignored_decisions",
  "completed",
  "missing_outcomes",
  "approved_imports",
  "unknown",
] as const;

/**
 * Count delivery outcomes separately from business actions. Sender
 * DNS is the only nonnumeric property allowed alongside these counts.
 */
const mail = [
  "sent",
  "delivered",
  "verified",
  "bounced",
  "complaints",
  "missing",
  "quarantined",
] as const;

/**
 * Site-wide counts over complete UTC hours, up to seven days per snapshot.
 * Include all four routes in the prescribed order, even for zero activity.
 * The mail section tracks receipts and sender DNS separately. Exclude
 * addresses, attempt identifiers and message contents from every field.
 */
export interface SiteDiagnostics {
  schema_version: 1;
  period_start: string;
  period_end: string;
  inventory_complete: boolean;
  routes: (Record<(typeof counters)[number], number> & { action: (typeof actions)[number] })[];
  mail: Record<(typeof mail)[number], number> & { sender_dns: "pass" | "fail" | "unknown" };
}

/**
 * Validate an exact reporting boundary. A timestamp within the hour cannot represent the
 * entire completed interval.
 */
function hour(value: unknown): number {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:00:00Z$/.test(value)) {
    return NaN;
  }
  const instant = Date.parse(value);
  return Number.isFinite(instant) && new Date(instant).toISOString().replace(".000", "") === value
    ? instant / 3600000
    : NaN;
}

/**
 * Check that the requested counters are nonnegative integers. Invalid or missing
 * measurements must not be treated as zero.
 */
function counts<T extends string>(
  row: unknown,
  fields: readonly T[],
): row is Record<T, number> & Record<string, unknown> {
  return (
    record(row) &&
    Object.keys(row).length === fields.length + 1 &&
    validCounters(row, fields, 100_000_000)
  );
}

/**
 * Validate mutually exclusive first-attempt classifications and the corresponding totals.
 * A snapshot must reconcile before it can be published.
 */
export function validSiteDiagnostics(value: unknown): value is SiteDiagnostics {
  if (
    !record(value) ||
    Object.keys(value).length !== 6 ||
    !["schema_version", "inventory_complete", "period_start", "period_end", "routes", "mail"].every(
      (key) => Object.hasOwn(value, key),
    ) ||
    value.schema_version !== 1 ||
    typeof value.inventory_complete !== "boolean"
  ) {
    return false;
  }
  const first = hour(value.period_start),
    last = hour(value.period_end),
    current = Date.now() / 3600000;
  if (!(last > first && last <= current && last >= current - 31 * 24 && last - first <= 168)) {
    return false;
  }
  const rows = value.routes;
  if (!Array.isArray(rows) || rows.length !== actions.length) {
    return false;
  }
  for (const [index, action] of actions.entries()) {
    const r: unknown = rows[index];
    if (
      !counts(r, counters) ||
      !Object.hasOwn(r, "action") ||
      r.action !== action ||
      r.uncovered_entries > r.entries ||
      r.assessed + r.local_denials + r.missing_checks + r.approved_imports !== r.attempts ||
      r.late_checks > r.assessed ||
      r.ignored_decisions > r.assessed ||
      r.missing_ack > r.assessed + r.local_denials ||
      r.completed > r.attempts ||
      r.missing_outcomes > r.completed ||
      r.approved_imports > r.completed ||
      r.unknown > r.attempts
    ) {
      return false;
    }
  }
  const row = value.mail;
  return (
    counts(row, mail) &&
    Object.hasOwn(row, "sender_dns") &&
    (row.sender_dns === "pass" || row.sender_dns === "fail" || row.sender_dns === "unknown") &&
    row.verified <= row.sent &&
    row.missing + Math.max(row.delivered, row.bounced, row.complaints) <= row.sent
  );
}
