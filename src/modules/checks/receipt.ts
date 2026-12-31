import {
  type JsonObject,
  instant,
  record,
  validID,
  validText,
} from "../../core/validation/values.js";

import { validMailAliases, validMailEvidence } from "../mail/evidence.js";
import { validMailSeries } from "../mail/mail-series.js";
import { validChecks } from "./check-results.js";
import { validActionDecision } from "./decision.js";
import { validAction, validConfidence, validList } from "../../core/validation/vocabulary.js";
import { validDetails } from "./evidence.js";

import type { Inspection, Report } from "./report.js";
import type { Mode } from "../../core/protocol/context.js";

/**
 * Permit minor disagreement between the server and application clocks
 * when reading an issuance time. Expiration receives no grace period.
 */
const maximumClockSkewMs = 60_000;

/**
 * Limit a decision to a single day from issuance. Long-lived application
 * sessions must obtain fresh evidence for subsequent protected actions.
 */
const maximumValidityMs = 86_400_000;

/**
 * Validate a standalone email or IP result. A valid inspection describes observations and
 * never grants permission to create an account.
 */
export function isInspection(body: unknown, policyVersion: number): body is Inspection {
  return (
    record(body) &&
    validChecks(body, policyVersion) &&
    validID(body.check_id) &&
    validMailEvidence(body.mail_evidence) &&
    validMailAliases(body.mail_aliases) &&
    (body.mail_wave === undefined || validMailSeries(body.mail_wave)) &&
    Number.isFinite(instant(body.checked_at))
  );
}

/**
 * Match every routing and identity field with the immutable request snapshot. An otherwise
 * valid decision for a different channel, step or policy mode must never be reused.
 */
function matchesRequest(body: JsonObject, context: JsonObject, mode: Mode): boolean {
  const step = context.step ?? "initial";
  return (
    body.mode === mode &&
    body.attempt_id === context.attempt_id &&
    body.flow_id === context.flow_id &&
    body.action === context.action &&
    body.channel === context.channel &&
    body.step === step &&
    body.route_code === context.route_code &&
    body.schema_version === context.schema_version &&
    body.sdk_version === context.sdk_version &&
    validID(body.assessment_id) &&
    validID(body.attempt_id) &&
    validID(body.flow_id) &&
    validAction(context.action) &&
    typeof context.channel === "string" &&
    ["web", "api", "mobile", "mini_app", "telegram"].includes(context.channel) &&
    typeof step === "string" &&
    ["initial", "after_email", "after_review"].includes(step)
  );
}

/**
 * Allow limited clock skew for issuance without extending the expiration deadline.
 * Compare against one instant so boundary checks cannot disagree across clock reads.
 */
function validLifetime(body: JsonObject): boolean {
  const issuedAt = instant(body.evaluated_at);
  const expiresAt = instant(body.expires_at);
  const now = Date.now();
  return (
    Number.isFinite(issuedAt) &&
    Number.isFinite(expiresAt) &&
    issuedAt <= now + maximumClockSkewMs &&
    expiresAt > issuedAt &&
    expiresAt <= issuedAt + maximumValidityMs &&
    expiresAt > now
  );
}

/**
 * Require the complete assessment envelope before exposing a typed decision. A missing
 * score field is a protocol error, while an explicit null can represent an unassessed
 * action when validated together with its status, band and risk breakdown.
 */
export function isReport(
  body: unknown,
  context: JsonObject,
  mode: Mode,
  policyVersion: number,
): body is Report {
  return (
    record(body) &&
    matchesRequest(body, context, mode) &&
    validLifetime(body) &&
    validChecks(body, policyVersion) &&
    validActionDecision(body) &&
    validConfidence(body.confidence) &&
    validList(body.reason_codes, validText) &&
    Object.hasOwn(body, "assessment_status") &&
    Object.hasOwn(body, "risk_score") &&
    validDetails(body)
  );
}
