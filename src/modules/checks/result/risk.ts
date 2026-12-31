import type { Confidence } from "../../../core/protocol/context.js";
import type { AssessmentStatus, RiskBand } from "../risk-bands.js";

/**
 * Independent point totals before the score is capped at 100. The four
 * components are always present on a measured result. An unassessed
 * operation has a null breakdown instead of four zero measurements.
 */
export interface RiskBreakdown {
  /**
   * Points attributed to mailbox observations after the service has
   * combined related evidence about the recipient.
   */
  readonly email: number;

  /**
   * Contribution from the network associated with the request.
   * A missing source is described separately by evidence coverage.
   */
  readonly network: number;

  /**
   * Points arising from measured activity during the current workflow,
   * such as submission timing and previous attempts.
   */
  readonly behavior: number;

  /**
   * Contribution of prior outcomes associated with the action.
   * It is recorded separately from behavior observed on this visit.
   */
  readonly history: number;
}

/**
 * Measurements available for complete and partial assessments. Coverage
 * is independent of severity, so a partial result may still have a high score.
 */
interface MeasuredRisk {
  /**
   * A partial result includes a score from the available evidence.
   * Inspect missing_signals before comparing coverage across attempts.
   */
  readonly assessment_status: Exclude<AssessmentStatus, "not_assessed">;

  /**
   * Sum of the four components, capped at 100. A measured zero belongs
   * to R0 and remains distinct from the absence of a score.
   */
  readonly risk_score: number;

  /**
   * Bucket selected by the published scale for this score. The SDK
   * checks that the supplied band agrees with the numeric value.
   */
  readonly risk_band: RiskBand;

  /**
   * Per-source contributions that explain the capped score. Their
   * sum can exceed 100 when several groups contribute points.
   */
  readonly risk: RiskBreakdown;
}

/**
 * The service explicitly withheld scoring. Preserve all three null values
 * when serializing this record so reports can exclude it from score averages.
 */
interface UnassessedRisk {
  /**
   * Discriminator for an evaluation that produced no score. The
   * application can still inspect its policy decision and reasons.
   */
  readonly assessment_status: "not_assessed";

  /**
   * No numeric measurement was produced. Avoid assigning this attempt
   * to the zero-score population in application metrics.
   */
  readonly risk_score: null;

  /**
   * Without a score there is no position on the risk scale. Even the
   * lowest risk band would imply a completed measurement.
   */
  readonly risk_band: null;

  /**
   * No contribution totals are available. A fabricated breakdown would
   * obscure which evaluations actually produced usable evidence.
   */
  readonly risk: null;
}

/**
 * Classification and evidence coverage accompany every risk state.
 * Check assessment_status before reading a measurement, and use the
 * policy decision independently when deciding what the site can do.
 */
export type RiskAssessment = (MeasuredRisk | UnassessedRisk) & {
  /**
   * Revision defining how scores map to risk bands. Retain it when
   * comparing this result with a historical assessment.
   */
  readonly scale_version: "bands-1";

  /**
   * Coverage and quality of the measurements used by the assessment.
   * This value is independent of the probability returned by a model.
   */
  readonly confidence: Confidence;

  /**
   * Distinct machine-readable classifications attached to the result.
   * An empty list means no category was reported.
   */
  readonly categories: readonly string[];

  /**
   * Main classification selected from categories. It can be absent
   * even when the response includes other diagnostic categories.
   */
  readonly primary_category?: string;

  /**
   * Sources or measurements that could not contribute evidence.
   * Use these identifiers when investigating an incomplete assessment.
   */
  readonly missing_signals?: readonly string[];
};
