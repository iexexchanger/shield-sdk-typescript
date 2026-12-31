import { instant, record, validCounters, validText } from "../../core/validation/values.js";
import { validList } from "../../core/validation/vocabulary.js";
import { riskBand, type AssessmentStatus, type RiskBand } from "../checks/risk-bands.js";

/**
 * A single rule advertised by the current policy. Optional time limits describe only
 * this rule and must not be interpreted as a global expiration for the connection.
 */
export interface CatalogCriterion {
  action: string;
  signal: string;
  category: string;
  unit: string;
  requires: string[];
  enabled: boolean;
  threshold: number;
  points: number;
  effect: string;
  excepted: boolean;
  unknown_effect?: string;
  window_seconds?: number;
  pause_seconds?: number;
  exception_until?: string;
}

/**
 * Report capabilities and limits advertised for the current credential. The server may
 * return its supported scale before a policy has been published for the profile.
 */
export interface Catalog {
  methods: string[];
  dimensions: string[];
  sections: string[];
  max_page_size: number;
  max_group_by: number;
  snapshot_seconds: number;
  max_days: Record<string, unknown>;
  limits: Record<string, unknown>;
  assessment_statuses: AssessmentStatus[];
  scale_version: "bands-1";
  criteria: CatalogCriterion[];
  risk_bands: { code: RiskBand; min: number; max: number }[];
  policy_version: number | null;
  effective_from?: string;
  review_at?: number;
  unit: ("attempt" | "assessment")[];
  basis: ("initial" | "all")[];
}

/**
 * The order of catalog entries is immaterial. Compare both edges of each interval with
 * the same scale used for assessments, including the adjacent score on either side.
 */
function validBands(value: unknown): boolean {
  if (!Array.isArray(value) || value.length !== 7) {
    return false;
  }
  const seen = new Set<RiskBand>();
  for (const entry of value) {
    if (!record(entry) || !validCounters(entry, ["min", "max"], 100)) {
      return false;
    }
    const { min, max } = entry;
    const code = riskBand(min);
    if (
      min > max ||
      entry.code !== code ||
      code !== riskBand(max) ||
      (min > 0 && code === riskBand(min - 1)) ||
      (max < 100 && code === riskBand(max + 1)) ||
      seen.has(code)
    ) {
      return false;
    }
    seen.add(code);
  }
  return true;
}

/**
 * Require complete rule descriptors so a missing flag or counter cannot silently
 * disable an advertised criterion when a consumer renders its policy settings.
 */
function validCriterion(value: unknown): boolean {
  if (!record(value)) {
    return false;
  }
  return (
    [value.action, value.signal, value.category, value.unit, value.effect].every(validText) &&
    validList(value.requires, validText) &&
    typeof value.enabled === "boolean" &&
    typeof value.excepted === "boolean" &&
    Number.isSafeInteger(value.threshold) &&
    Number.isSafeInteger(value.points) &&
    (value.unknown_effect === undefined || validText(value.unknown_effect)) &&
    (value.pause_seconds === undefined || validCounters(value, ["pause_seconds"])) &&
    (value.window_seconds === undefined || validCounters(value, ["window_seconds"])) &&
    (value.exception_until === undefined || Number.isFinite(instant(value.exception_until)))
  );
}

/**
 * Accept new capability names while enforcing their wire shape. Duplicate values
 * cannot stand in for distinct methods, dimensions or assessment statuses.
 */
function uniqueNames(value: unknown): value is string[] {
  return (
    Array.isArray(value) && validList(value, validText) && new Set(value).size === value.length
  );
}

/**
 * Check the complete response before exposing any catalog field. A published revision
 * requires both an effective timestamp and its review threshold.
 */
export function validCatalog(data: Record<string, unknown>): boolean {
  if (data.policy_version !== null) {
    if (
      !validCounters(data, ["policy_version"]) ||
      data.policy_version < 1 ||
      data.effective_from === undefined ||
      data.review_at === undefined
    ) {
      return false;
    }
  }
  const statuses = data.assessment_statuses;
  return (
    uniqueNames(data.methods) &&
    uniqueNames(data.dimensions) &&
    uniqueNames(data.sections) &&
    validCounters(data, ["max_page_size", "max_group_by", "snapshot_seconds"]) &&
    data.max_page_size >= 1 &&
    data.max_page_size <= 200 &&
    data.max_group_by >= 1 &&
    data.max_group_by <= 2 &&
    record(data.max_days) &&
    record(data.limits) &&
    uniqueNames(statuses) &&
    statuses.length === 3 &&
    ["complete", "partial", "not_assessed"].every((status) => statuses.includes(status)) &&
    data.scale_version === "bands-1" &&
    validBands(data.risk_bands) &&
    validList(data.criteria, validCriterion) &&
    validList(data.unit, (unit) => unit === "attempt" || unit === "assessment") &&
    validList(data.basis, (basis) => basis === "initial" || basis === "all") &&
    (data.effective_from === undefined || Number.isFinite(instant(data.effective_from))) &&
    (data.review_at === undefined || Number.isSafeInteger(data.review_at))
  );
}
