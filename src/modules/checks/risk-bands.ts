import { record } from "../../core/validation/values.js";

/**
 * Label for one interval on the bands-1 scale. R0 includes a measured
 * zero. A missing score has no band, so never substitute R0 when grouping
 * unassessed attempts in a report.
 */
export type RiskBand = "R0" | "R1" | "R2" | "R3" | "R4" | "R5" | "R6";

/**
 * Availability of scoring evidence. A partial assessment still contains a
 * score and a breakdown. Only not_assessed uses null for all scored fields.
 */
export type AssessmentStatus = "complete" | "partial" | "not_assessed";

/**
 * Map an integer score to the corresponding bands-1 interval. Unknown or fractional scores
 * must not be rounded into a valid risk category.
 */
export function riskBand(score: number): RiskBand {
  if (!Number.isInteger(score) || score < 0 || score > 100) {
    throw new RangeError("invalid_risk_score");
  }
  if (score <= 9) {
    return "R0";
  }
  if (score <= 29) {
    return "R1";
  }
  if (score <= 44) {
    return "R2";
  }
  if (score <= 59) {
    return "R3";
  }
  if (score <= 69) {
    return "R4";
  }
  if (score <= 84) {
    return "R5";
  }
  return "R6";
}

/**
 * Check category membership and uniqueness together with the scale, score
 * and component totals. A primary category must appear in the category list,
 * even when only part of the evidence was available.
 */
export function validRiskBands(body: Record<string, unknown>): boolean {
  if (!validRiskScore(body) || !validBreakdown(body)) {
    return false;
  }
  const categories = body.categories;
  return (
    body.scale_version === "bands-1" &&
    Array.isArray(categories) &&
    categories.every(validCategory) &&
    new Set(categories).size === categories.length &&
    (!Object.hasOwn(body, "primary_category") ||
      categories.some((value) => value === body.primary_category))
  );
}

/**
 * Use the protocol's stable category identifier for both full assessments and compact
 * rows. A localized reason cannot be used to group assessments by category.
 */
export function validCategory(value: unknown): value is string {
  return typeof value === "string" && /^[a-z][a-z0-9._-]{0,79}$/.test(value);
}

/**
 * Check the score and band together even on brief report rows that omit the breakdown.
 * Only an unassessed operation can legitimately have two null measurements.
 */
export function validRiskScore(body: Record<string, unknown>): boolean {
  if (Object.hasOwn(body, "risk_level")) {
    return false;
  }
  if (body.assessment_status === "not_assessed") {
    return body.risk_score === null && body.risk_band === null;
  }
  const score = body.risk_score;
  return (
    (body.assessment_status === "complete" || body.assessment_status === "partial") &&
    typeof score === "number" &&
    Number.isInteger(score) &&
    score >= 0 &&
    score <= 100 &&
    body.risk_band === riskBand(score)
  );
}

/**
 * Check the sum of all four contributions before comparing with the capped score. The
 * reported score saturates at one hundred even when the evidence exceeds it.
 */
function validBreakdown(body: Record<string, unknown>): boolean {
  const parts = body.risk;
  if (body.assessment_status === "not_assessed") {
    return parts === null;
  }
  if (!record(parts) || Object.keys(parts).length !== 4) {
    return false;
  }
  let sum = 0;
  for (const field of ["email", "network", "behavior", "history"]) {
    const points = parts[field];
    if (typeof points !== "number" || !Number.isInteger(points) || points < 0 || points > 100) {
      return false;
    }
    sum += points;
  }
  const score = Math.min(100, sum);
  return body.risk_score === score;
}
