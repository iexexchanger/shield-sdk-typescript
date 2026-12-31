import { type JsonObject, validID, validText } from "../../core/validation/values.js";
import { validRoute } from "../../core/protocol/routes.js";
import { validMailAliases, validMailEvidence } from "../mail/evidence.js";
import { validMailSeries } from "../mail/mail-series.js";
import { validModelEvidence } from "./decision.js";
import { validList } from "../../core/validation/vocabulary.js";
import { validNetworkEvidence } from "./network-evidence.js";
import { validProtection } from "./protection.js";
import { validTrace } from "./rule-trace.js";
import { validRiskBands } from "./risk-bands.js";

/**
 * Only bounded public text may accompany these sections. Apply the
 * same text predicate to every element, including a single missing signal.
 */
const textLists = ["campaign_reasons", "campaign_messages", "reason_messages", "missing_signals"];

/**
 * Some local evidence fixtures omit the entire score section. Reject
 * orphaned bands or breakdowns in that case. A live assessment separately
 * requires risk_score, including an explicit null for not_assessed.
 */
function validRisk(body: JsonObject): boolean {
  if (Object.hasOwn(body, "risk_score")) {
    return validRiskBands(body);
  }
  return !["risk", "risk_band", "risk_level"].some((field) => Object.hasOwn(body, field));
}

/**
 * Validate identity, coverage and localization metadata before checking a protection
 * rule. One matching campaign reason cannot make unrelated malformed entries trustworthy.
 */
function validContext(body: JsonObject): boolean {
  for (const field of ["campaign_id", "sdk_version"]) {
    if (body[field] !== undefined && !validID(body[field])) {
      return false;
    }
  }
  for (const field of ["campaign_truncated", "tor_conflict"]) {
    if (body[field] !== undefined && typeof body[field] !== "boolean") {
      return false;
    }
  }
  for (const field of textLists) {
    if (body[field] !== undefined && !validList(body[field], validText)) {
      return false;
    }
  }
  return true;
}

/**
 * Mail routing and alias observations apply across actions. A coordinated registration
 * wave is meaningful only on the signup path and must agree with the proposed measure.
 */
function validMailContext(body: JsonObject): boolean {
  return (
    validMailEvidence(body.mail_evidence) &&
    validMailAliases(body.mail_aliases) &&
    (!("mail_wave" in body) || (body.action === "auth.register" && validMailSeries(body.mail_wave)))
  );
}

/**
 * A fallback can govern a failed enforcement attempt only. A shadow response cannot
 * change the application's behavior when the upstream service becomes unavailable.
 */
function validFailurePolicy(body: JsonObject): boolean {
  if (!("failure_policy" in body)) {
    return true;
  }
  return (
    body.mode === "enforce" && (body.failure_policy === "defer" || body.failure_policy === "deny")
  );
}

/**
 * Compose evidence validators for complete responses and local policy fixtures. The
 * receipt validator separately binds live decisions to the request, policy and expiry.
 */
export function validDetails(body: JsonObject): boolean {
  return (
    validRoute(body) &&
    validContext(body) &&
    validFailurePolicy(body) &&
    validRisk(body) &&
    validNetworkEvidence(body) &&
    validMailContext(body) &&
    validTrace(body.rule_trace) &&
    validProtection(body) &&
    validModelEvidence(body)
  );
}
