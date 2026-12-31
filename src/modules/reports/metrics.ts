import { knownKey, record, validCounters } from "../../core/validation/values.js";
import type { ReportMethod } from "./query.js";

/**
 * Each report has a distinct set of mandatory measurements. Require
 * the complete set before exposing a typed snapshot to the application.
 */
const counters = {
  registrations: [
    "signups",
    "created",
    "accounts",
    "unlinked_creations",
    "activated",
    "verified",
    "useful",
    "abuse",
    "reversed",
    "mature",
    "mature_unknown",
    "verified_abuse",
    "mature_1d",
    "mature_unknown_1d",
    "mature_30d",
    "mature_unknown_30d",
    "privilege_checks",
    "privilege_allowed",
  ],
  mail: [
    "attempts",
    "disposable",
    "alias_measured",
    "multiple_variants",
    "verification_expected",
    "verified",
    "send_attempts",
    "sent",
    "delivered",
    "bounced",
    "hard_bounce",
    "soft_bounce",
    "complaints",
    "unlinked_messages",
  ],
  network: ["attempts", "tor_conflicts", "unknown"],
  exchange: [
    "attempts",
    "exchange.created",
    "exchange.paid",
    "exchange.completed",
    "exchange.expired",
    "exchange.cancelled",
    "reserve.held",
    "reserve.released",
    "expired_then_paid",
    "expired_unpaid",
  ],
  effectiveness: [
    "attempts",
    "immature",
    "mature",
    "unknown",
    "abuse",
    "detected",
    "legitimate",
    "false_restrictions",
  ],
  usage: ["units", "receipts"],
} as const;

/**
 * Derive the public metric names directly from the checked wire fields. A usage report
 * preserves the difference between no observed retries and no available retry window.
 */
export type ReportMetrics<M extends keyof typeof counters> = Record<
  (typeof counters)[M][number],
  number
> &
  (M extends "usage"
    ? { reported_retries: number | null; balance: Record<string, unknown> }
    : unknown);

/**
 * A valid counter is an exact nonnegative integer. Reject incomplete ledgers instead of
 * allowing applications to silently replace missing values with zero.
 */
export function validMetrics(method: ReportMethod, data: Record<string, unknown>): boolean {
  if (!knownKey(counters, method) || !validCounters(data, counters[method])) {
    return false;
  }
  if (method !== "usage") {
    return true;
  }
  return (
    record(data.balance) &&
    (data.reported_retries === null || validCounters(data, ["reported_retries"]))
  );
}
