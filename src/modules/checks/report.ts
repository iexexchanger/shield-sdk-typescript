import type { CheckResults } from "./result/checks.js";
import type { ReportContext } from "./result/context.js";
import type { PolicyDecision } from "./result/policy.js";
import type { RiskAssessment } from "./result/risk.js";
import type { ReportEvidence } from "./result/evidence.js";

/**
 * One immutable decision for a submitted business step. The component types
 * describe distinct parts of the same JSON document, retaining field names
 * such as assessment_id without exposing an untyped response dictionary.
 *
 * Narrow on assessment_status before reading the score. Recheck the
 * decision with checks.permits immediately before committing the action.
 */
export type Report = ReportContext &
  PolicyDecision &
  RiskAssessment &
  CheckResults &
  ReportEvidence;

export type { Check, CheckResults, Inspection } from "./result/checks.js";
export type { CheckStatus } from "../../core/validation/observation.js";
export type { ReportContext } from "./result/context.js";
export type { PolicyDecision } from "./result/policy.js";
export type { RiskAssessment, RiskBreakdown } from "./result/risk.js";
export type { ReportEvidence, ModelPrediction } from "./result/evidence.js";
export type { InfrastructureEvidence, NetworkEvidence } from "./result/network.js";
export type { AutomaticDecision, RuleTrace, RuleEvaluation } from "./result/rules.js";
