import { record, validCounters, validText } from "../../core/validation/values.js";
import { sections } from "./query.js";
import type { RiskBand } from "../checks/risk-bands.js";

/**
 * Missing populations and incompatible filters can make a ratio
 * undefined. Require an explicit reason in place of an invented zero.
 */
const ratioReasons = [
  "missing_windows",
  "partial_window",
  "incomplete_windows",
  "inconsistent_windows",
  "zero_denominator",
  "incomparable_filter",
  "incomparable_unit",
] as const;

/**
 * A selected projection can omit reconciliation data. Preserve zero
 * when an optional count is present and require a valid integer.
 */
const optionalCounters = [
  "windows",
  "submitted",
  "technical_errors",
  "retries",
  "reconciled_eligible",
  "reconciled_assessed",
  "outside_windows",
] as const;

/**
 * Primitive totals used to reconcile a summary. Derived rates are meaningful only when the
 * corresponding counters agree.
 */
export interface SummaryCounts {
  coverage: {
    eligible: number | null;
    ratio: number | null;
    ratio_reason?: (typeof ratioReasons)[number];
    windows?: number;
    submitted?: number;
    technical_errors?: number;
    retries?: number;
    inconsistent?: boolean;
    reconciled_eligible?: number;
    reconciled_assessed?: number;
    outside_windows?: number;
    complete: number;
    partial: number;
    assessed: number;
    not_assessed: number;
  };
  risk_bands: Record<RiskBand, number>;
  application: {
    observed?: number;
    expected: number;
    confirmed: number;
    pending: number;
    different_among_confirmed: number;
  };
  outcomes: { known?: number; confirmed_abuse: number; status: string };
}

/**
 * Preserve diagnostic counters even when the reporting window is incomplete. Only a
 * fully reconciled interval can publish a ratio, calculated from the matched population
 * and the eligible attempts for that exact interval.
 */
function validRatio(coverage: Record<string, unknown>, assessed: number): boolean {
  for (const name of optionalCounters) {
    if (Object.hasOwn(coverage, name) && !validCounters(coverage, [name])) {
      return false;
    }
  }
  const { eligible, ratio, ratio_reason: reason, inconsistent } = coverage;
  if (reason !== undefined && (ratio !== null || !ratioReasons.some((entry) => entry === reason))) {
    return false;
  }
  if (
    inconsistent !== undefined &&
    (typeof inconsistent !== "boolean" || (inconsistent && ratio !== null))
  ) {
    return false;
  }
  /*
   * Matched assessments are a subset of all scored attempts, even when
   * some windows are missing. Incomplete windows can still report more
   * matches than eligible slots, so compare those only for a full period.
   */
  const matched = coverage.reconciled_assessed ?? assessed;
  if (typeof matched !== "number" || matched > assessed) {
    return false;
  }
  if (eligible === null) {
    return ratio === null;
  }
  if (typeof eligible !== "number" || !Number.isSafeInteger(eligible) || eligible < 0) {
    return false;
  }
  if (
    matched !== assessed ||
    matched > eligible ||
    (coverage.outside_windows ?? 0) !== 0 ||
    (coverage.reconciled_eligible !== undefined && coverage.reconciled_eligible !== eligible)
  ) {
    return false;
  }
  return eligible === 0 ? ratio === null : ratio === matched / eligible;
}

/**
 * The risk histogram counts only measured attempts. Validate the aggregate itself as
 * a safe integer because adding two valid counters can exceed JavaScript's exact range.
 */
function countBands(bands: unknown): number | undefined {
  if (!record(bands)) {
    return undefined;
  }
  let total = 0;
  for (let index = 0; index <= 6; index++) {
    const band = bands["R" + index];
    if (typeof band !== "number" || !Number.isSafeInteger(band) || band < 0) {
      return undefined;
    }
    total += band;
  }
  return Number.isSafeInteger(total) ? total : undefined;
}

/**
 * Validate each requested set of counters, even if the caller has selected coverage
 * without requesting the histogram needed for a separate population comparison.
 */
function validCoverage(coverage: unknown, measured: number | undefined): boolean {
  return (
    record(coverage) &&
    validCounters(coverage, ["assessed", "complete", "partial", "not_assessed"]) &&
    (measured === undefined || measured === coverage.assessed) &&
    coverage.complete + coverage.partial === coverage.assessed &&
    validRatio(coverage, coverage.assessed)
  );
}

/**
 * Every expected acknowledgment is either pending or confirmed. Only a confirmed
 * acknowledgment can disagree with the decision originally returned by Shield.
 */
function validApplication(application: unknown): boolean {
  return (
    record(application) &&
    (!Object.hasOwn(application, "observed") || validCounters(application, ["observed"])) &&
    validCounters(application, ["expected", "confirmed", "pending", "different_among_confirmed"]) &&
    application.expected === application.confirmed + application.pending &&
    application.confirmed >= application.different_among_confirmed
  );
}

/**
 * Validate confirmed abuse against observed outcomes whenever their total is available.
 * A missing total does not establish that a population is empty.
 */
function validOutcomes(outcomes: unknown): boolean {
  return (
    record(outcomes) &&
    validCounters(outcomes, ["confirmed_abuse"]) &&
    validText(outcomes.status) &&
    (!Object.hasOwn(outcomes, "known") ||
      (validCounters(outcomes, ["known"]) && outcomes.known >= outcomes.confirmed_abuse))
  );
}

/**
 * Summary and coverage responses always contain the complete set of counters. A time
 * series may request only specific sections. Validate every section that is present,
 * require all requested sections and compare totals whenever both are available.
 */
export function validSummary(value: unknown, include?: readonly (keyof SummaryCounts)[]): boolean {
  if (!record(value)) {
    return false;
  }
  const required = include?.length ? include : sections;
  if (!required.every((name) => Object.hasOwn(value, name))) {
    return false;
  }
  const measured = countBands(value.risk_bands);
  return (
    (!("risk_bands" in value) || measured !== undefined) &&
    (!("coverage" in value) || validCoverage(value.coverage, measured)) &&
    (!("application" in value) || validApplication(value.application)) &&
    (!("outcomes" in value) || validOutcomes(value.outcomes))
  );
}
