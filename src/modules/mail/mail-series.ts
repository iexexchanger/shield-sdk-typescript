import { knownKey, record, validCounters } from "../../core/validation/values.js";

import { type MailSeries, counters, reasons } from "./types.js";

/**
 * The service returns aggregate series information. Keep individual
 * mailboxes and provider-specific source records out of this document.
 */
const fields = new Set<string>([
  "version",
  "id",
  "scope",
  "status",
  "reason",
  "seconds",
  "proposed",
  ...counters,
]);

/**
 * Check the counters and allowed reasons of a series as received. Numeric strings cannot
 * substitute for measured values in the protocol.
 */
export function validMailSeries(value: unknown): value is MailSeries {
  if (!record(value) || !validCounters(value, counters, 1025)) return false;
  const row = value;
  if (
    row.version !== 1 ||
    Object.keys(row).some((key) => !fields.has(key)) ||
    typeof row.status !== "string" ||
    !knownKey(reasons, row.status) ||
    row.reason !== reasons[row.status] ||
    typeof row.scope !== "string" ||
    !["unknown", "domain", "branch", "zone", "infrastructure"].includes(row.scope) ||
    typeof row.seconds !== "number" ||
    ![0, 60, 600, 3600, 86400].includes(row.seconds)
  )
    return false;
  if (
    "proposed" in row &&
    (row.groups < 2 ||
      typeof row.proposed !== "string" ||
      !["verify_email", "review", "limit"].includes(row.proposed))
  )
    return false;
  if (row.groups === 0) {
    if ("id" in row || !counters.every((key) => row[key] === 0)) return false;
    if (row.status === "partial") return row.scope !== "unknown" && row.seconds > 0;
    return (
      ["quiet", "missing"].includes(row.status) && row.scope === "unknown" && row.seconds === 0
    );
  }
  return (
    typeof row.id === "string" &&
    /^[a-f0-9]{32}$/.test(row.id) &&
    row.scope !== "unknown" &&
    row.seconds > 0 &&
    validEvidence(row) &&
    row.hosts > 0 &&
    row.single_hosts <= row.hosts &&
    2 * row.hosts - row.single_hosts <= row.attempts &&
    (row.single_hosts < row.hosts || row.hosts === row.attempts) &&
    row.networks <= row.attempts &&
    row.mailboxes > 0 &&
    row.mailboxes <= row.attempts &&
    row.created <= row.attempts &&
    row.abuse <= row.created &&
    row.abuse <= row.mailboxes &&
    row.good + row.abuse <= row.created
  );
}

/**
 * Linked registrations can justify email confirmation. A stricter measure requires
 * independent evidence of abuse.
 */
function validEvidence(
  row: Record<(typeof counters)[number], number> & Record<string, unknown>,
): boolean {
  switch (row.status) {
    case "observed":
      return row.groups === 1;
    case "linked":
      return (
        row.groups === 2 && row.good === 0 && (!row.proposed || row.proposed === "verify_email")
      );
    case "confirmed":
      return [2, 3].includes(row.groups) && row.good === 0 && row.abuse > 0;
    default:
      return false;
  }
}
