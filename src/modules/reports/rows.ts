import { type JsonObject, instant, validCounters, validID } from "../../core/validation/values.js";
import { validAction, validDecision } from "../../core/validation/vocabulary.js";
import { validCategory, validRiskScore, type RiskBand } from "../checks/risk-bands.js";
import type { Action, Decision } from "../../core/protocol/context.js";
import type { PageMethod, ReportQuery } from "./query.js";
import { validSummary, type SummaryCounts } from "./summary.js";

/**
 * Lightweight identification and risk metadata shared by assessment details and attempt
 * pages. An unavailable score must remain distinct from a measured score of zero.
 */
export type AssessmentBrief = JsonObject & {
  assessment_id: string;
  attempt_id: string;
  action: Action;
  decision: Decision;
  evaluated_at: string;
  primary_category: string | null;
} & (
    | { assessment_status: "not_assessed"; risk_score: null; risk_band: null }
    | { assessment_status: "complete" | "partial"; risk_score: number; risk_band: RiskBand }
  );

/**
 * Select the item type from the endpoint. Only a time series supports partial totals,
 * because its include list can select individual sections independently of one another.
 */
export interface ReportRows {
  attempts: AssessmentBrief;
  campaigns: JsonObject & { campaign_id: string; attempts: number };
  breakdown: JsonObject & { kind: "value" | "other" | "unknown"; count: number };
  timeseries: JsonObject & { from: string; to: string; partial: boolean } & Partial<SummaryCounts>;
}

/**
 * Check the required identity and category on both full and compact assessment records.
 * Detailed reports additionally reconcile their categories and risk contributions.
 */
export function validAssessmentIdentity(row: JsonObject): boolean {
  return (
    validID(row.assessment_id) &&
    validID(row.attempt_id) &&
    validAction(row.action) &&
    validDecision(row.decision) &&
    Number.isFinite(instant(row.evaluated_at)) &&
    (row.primary_category === null || validCategory(row.primary_category))
  );
}

/**
 * Verify the requested projection before returning a page. Matching envelope metadata
 * alone does not guarantee that its records belong to the selected report.
 */
export function validRow(method: PageMethod, query: ReportQuery, row: JsonObject): boolean {
  switch (method) {
    case "attempts":
      return (
        validAssessmentIdentity(row) &&
        validRiskScore(row) &&
        (!("risk" in row) || (row.risk === null) === (row.assessment_status === "not_assessed"))
      );
    case "campaigns":
      return validID(row.campaign_id) && validCounters(row, ["attempts"]);
    case "breakdown":
      return (
        (row.kind === "value" || row.kind === "other" || row.kind === "unknown") &&
        validCounters(row, ["count"])
      );
    case "timeseries":
      return (
        instant(row.from) < instant(row.to) &&
        typeof row.partial === "boolean" &&
        validSummary(row, query.include)
      );
  }
}
