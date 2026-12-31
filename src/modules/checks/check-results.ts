import { validStatus } from "../../core/validation/observation.js";
import { instant, record, validText } from "../../core/validation/values.js";
import { validConfidence, validList } from "../../core/validation/vocabulary.js";

/**
 * These fields can be displayed with a check. Validate the same
 * byte and character limits applied to mandatory response text.
 */
const optionalLabels = ["source", "suggested_domain", "source_version"];

/**
 * Thresholds, delays and counts share a nonnegative integer encoding.
 * Missing measurements remain absent when presenting this check.
 */
const optionalMeasurements = ["threshold", "observed", "points", "window_seconds", "pause_seconds"];

/**
 * Validate an individual check before displaying its localized message. Optional counters
 * must retain their original numeric representation, including a legitimate zero.
 */
function validCheck(value: unknown): boolean {
  if (!record(value)) {
    return false;
  }
  if (
    !validText(value.id) ||
    !validText(value.reason) ||
    !validText(value.effect) ||
    !validText(value.message) ||
    typeof value.status !== "string" ||
    !validStatus(value.status)
  ) {
    return false;
  }
  if (value.confidence !== undefined && !validConfidence(value.confidence)) {
    return false;
  }
  if (value.source_updated_at !== undefined && !Number.isFinite(instant(value.source_updated_at))) {
    return false;
  }

  for (const field of optionalLabels) {
    if (value[field] !== undefined && !validText(value[field])) {
      return false;
    }
  }
  for (const field of optionalMeasurements) {
    const measurement = value[field];
    if (measurement === undefined) {
      continue;
    }
    if (typeof measurement !== "number" || !Number.isSafeInteger(measurement) || measurement < 0) {
      return false;
    }
  }
  return true;
}

/**
 * Both assessments and standalone inspections require a nonempty set of observations
 * under the configured policy revision. Reject the entire set if any entry is malformed.
 */
export function validChecks(body: Record<string, unknown>, policyVersion: number): boolean {
  return (
    body.policy_version === policyVersion &&
    Array.isArray(body.checks) &&
    body.checks.length > 0 &&
    validList(body.checks, validCheck)
  );
}
