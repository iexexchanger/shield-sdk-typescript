import { validStatus } from "../../core/validation/observation.js";
import { instant, record, code } from "../../core/validation/values.js";

/**
 * Group mailbox observations by their operational purpose. A delivery
 * problem and an ownership check require different responses from a site.
 */
const mailCategories = new Set([
  "syntax",
  "route",
  "generation",
  "service",
  "delivery",
  "ownership",
  "abuse",
]);

/**
 * Mail evidence can recommend follow-up work. Keep these suggestions
 * separate from the decisions that control business actions.
 */
const mailActions = new Set([
  "wait",
  "review",
  "verify_ownership",
  "correct_address",
  "suspend",
  "check_consent",
  "refresh_route",
]);

/**
 * The mail evidence schema exposes bounded observations and timing.
 * Mailbox identities and internal provider records must stay outside it.
 */
const mailKeys = new Set([
  "category",
  "status",
  "reason",
  "source",
  "observed_at",
  "source_version",
  "recheck_at",
  "action",
]);

/**
 * Short and daily observations have distinct populations. Validate
 * each supplied counter without filling in any missing measurements.
 */
const aliasCounters = ["variants_10m", "attempts_10m", "variants_24h"];

/**
 * An alias observation carries its own grouping version, counters and
 * coverage. Permit only the published fields for this section.
 */
const aliasKeys = new Set([
  ...aliasCounters,
  "version",
  "status",
  "reason",
  "coverage",
  "features",
  "registry_revision",
]);

/**
 * An observed alias series does not necessarily affect a decision.
 * Keep proposed, applied and paused states distinguishable.
 */
const aliasStatuses = new Set([
  "unavailable",
  "normal",
  "observed",
  "proposed",
  "applied",
  "covered",
  "paused",
]);

/**
 * Reason codes describe the correlation behind the observation. A
 * display string cannot replace one of these protocol values.
 */
const aliasReasons = new Set([
  "MAIL_ALIAS_SERIES",
  "MAIL_ALIAS_REGISTRATION",
  "MAIL_ALIAS_RESERVE",
  "MAIL_ALIAS_SEND",
  "MAIL_ALIAS_SOURCE",
  "MAIL_ALIAS_DISTRIBUTED",
  "MAIL_ALIAS_SLOW",
]);

/**
 * Identify whether the series was measured completely. Saturation
 * and collection failures both limit interpretation of the counters.
 */
const aliasCoverage = new Set(["exact", "saturated", "deadline", "timeout", "error", "missing"]);

/**
 * Use the documented scale of each alias feature. Some counters reserve
 * negative one for missing evidence while velocity can be negative.
 */
const windowBounds = {
  new_variants_10m: [0, 8192],
  previous_variants_10m: [0, 8192],
  session_attempts_10m: [-1, 8192],
  sources_10m: [-1, 8192],
  recipients_10m: [-1, 8192],
  sessions_10m: [-1, 8192],
  forms_10m: [-1, 8192],
  purposes_10m: [-1, 8192],
  new_share_bp: [0, 10000],
  velocity_bp: [-10000, 10000],
  session_repeat_bp: [-1, 10000],
  load_72h_bp: [0, 81920000],
} as const;

/**
 * Validate the full alias observation window. Preserve the distinction between an unknown
 * relationship and an observed zero, including the expected decay scale.
 */
function validAliasWindow(value: unknown): boolean {
  if (
    !record(value) ||
    value.version !== "alias-window-v1" ||
    !Number.isFinite(instant(value.at)) ||
    Object.keys(value).length !== Object.keys(windowBounds).length + 2
  )
    return false;
  return Object.entries(windowBounds).every(([name, [min, max]]) => {
    const current = value[name];
    return (
      typeof current === "number" && Number.isInteger(current) && current >= min && current <= max
    );
  });
}

/**
 * Check each available alias group without manufacturing missing evidence. A supplied
 * section must satisfy the complete contract for its grouping revision.
 */
export function validMailAliases(value: unknown): boolean {
  if (value === undefined) return true;
  return (
    record(value) &&
    Object.keys(value).every((key) => aliasKeys.has(key)) &&
    typeof value.version === "string" &&
    ["unavailable", "family-v2"].includes(value.version) &&
    typeof value.status === "string" &&
    aliasStatuses.has(value.status) &&
    (value.reason === undefined ||
      (typeof value.reason === "string" && aliasReasons.has(value.reason))) &&
    (value.registry_revision === undefined ||
      (typeof value.registry_revision === "number" &&
        Number.isInteger(value.registry_revision) &&
        value.registry_revision >= 1 &&
        value.registry_revision <= 2147483647)) &&
    (value.coverage === undefined ||
      (typeof value.coverage === "string" && aliasCoverage.has(value.coverage))) &&
    (value.features === undefined || validAliasWindow(value.features)) &&
    aliasCounters.every((key) => {
      const counter = value[key];
      return typeof counter === "number" && Number.isSafeInteger(counter) && counter >= 0;
    })
  );
}

/**
 * Accept only technical fields for one mail observation. Message contents and raw
 * transport replies cannot enter a decision report or the SDK journal.
 */
export function validMailEvidence(value: unknown): boolean {
  if (value === undefined) {
    return true;
  }
  if (!Array.isArray(value) || value.length > mailCategories.size) {
    return false;
  }
  const seen = new Set<string>();
  for (const item of value) {
    if (
      !record(item) ||
      Object.keys(item).some((key) => !mailKeys.has(key)) ||
      typeof item.category !== "string" ||
      !mailCategories.has(item.category) ||
      seen.has(item.category) ||
      typeof item.status !== "string" ||
      !validStatus(item.status) ||
      !code(item.reason) ||
      typeof item.source !== "string" ||
      !/^[a-z_]{1,64}$/.test(item.source)
    ) {
      return false;
    }
    if (
      item.action !== undefined &&
      (typeof item.action !== "string" || !mailActions.has(item.action))
    ) {
      return false;
    }
    if (
      item.source_version !== undefined &&
      (typeof item.source_version !== "string" ||
        !/^[A-Za-z0-9_-]{1,80}$/.test(item.source_version))
    ) {
      return false;
    }
    for (const field of ["observed_at", "recheck_at"]) {
      if (item[field] !== undefined && !Number.isFinite(instant(item[field]))) {
        return false;
      }
    }
    seen.add(item.category);
  }
  return true;
}
