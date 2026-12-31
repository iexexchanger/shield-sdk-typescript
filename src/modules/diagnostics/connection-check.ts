import { validSiteDiagnostics } from "./snapshot.js";

/**
 * Map aggregate discrepancies to the issues an operator can investigate.
 * The affected count for each reason comes from its own route measurement.
 */
const reasons = [
  "ignored_decisions",
  "missing_checks",
  "late_checks",
  "missing_ack",
  "missing_outcomes",
  "unknown",
  "uncovered_entries",
] as const;

/**
 * Reconcile a structurally valid window before reporting site health.
 * A problem can affect a known number of attempts or the whole inventory,
 * in which case affected is null. A clean window with no attempts is empty.
 * Malformed documents raise an error instead of yielding a health status.
 */
export function connectionCheck(snapshot: unknown) {
  if (!validSiteDiagnostics(snapshot)) {
    throw new TypeError("invalid_site_diagnostics");
  }
  const issues: { reason: string; affected: number | null }[] = [];
  if (Math.floor(Date.now() / 1000) - Date.parse(snapshot.period_end) / 1000 > 86400) {
    issues.push({ reason: "stale", affected: null });
  }
  if (!snapshot.inventory_complete) {
    issues.push({ reason: "inventory", affected: null });
  }
  const attempts = snapshot.routes.reduce((sum, route) => sum + route.attempts, 0);
  for (const reason of reasons) {
    const affected = snapshot.routes.reduce((sum, route) => sum + route[reason], 0);
    if (affected) {
      issues.push({ reason, affected });
    }
  }
  if (snapshot.mail.missing) {
    issues.push({ reason: "mail_receipts", affected: snapshot.mail.missing });
  }
  /*
   * A quarantined receipt does not establish a final delivery result. Keep it visible as an
   * unresolved integration issue.
   */
  if (snapshot.mail.quarantined) {
    issues.push({ reason: "mail_quarantined", affected: snapshot.mail.quarantined });
  }
  if (snapshot.mail.sender_dns === "fail") {
    issues.push({ reason: "sender_dns", affected: null });
  }
  return {
    status: issues.length ? "attention" : attempts ? "consistent" : "empty",
    schema_version: snapshot.schema_version,
    last_closed_hour: snapshot.period_end,
    attempts,
    issues,
  } as const;
}
