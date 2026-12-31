import { integer } from "../../core/validation/schema.js";
import { validExport } from "../exports/receipt.js";
import { cursor, isPageMethod, type ReportMethod, type ReportQuery } from "./query.js";
import {
  type JsonObject,
  instant,
  record,
  validID,
  validText,
} from "../../core/validation/values.js";
import { validDecision, validList } from "../../core/validation/vocabulary.js";
import { validSummary } from "./summary.js";
import { validRiskBands } from "../checks/risk-bands.js";

import { validCatalog } from "./catalog.js";
import { validMetrics } from "./metrics.js";
import { validAssessmentIdentity, validRow } from "./rows.js";

import type { Snapshots } from "./types.js";

/**
 * Snapshot row counts must remain exact even when a single file contains
 * many pages of data. Fractions and unsafe integers cannot certify its size.
 */
const count = integer();

/**
 * A cursor tracks delivery progress, while the object version orders persisted updates.
 * Compare versions as decimal strings to avoid losing adjacent values in a JavaScript
 * number.
 */
function validObjectVersion(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[1-9][0-9]{0,18}$/.test(value) &&
    (value.length < 19 || value <= "9223372036854775807")
  );
}

/**
 * Validate increasing publication positions while allowing gaps. A nonempty page must
 * advance the cursor, or downstream synchronization could loop on the same records
 * forever.
 */
function validChanges(query: ReportQuery, data: JsonObject, items: JsonObject[]): boolean {
  if (typeof data.has_more !== "boolean" || (data.has_more && items.length === 0)) {
    return false;
  }
  const seen = new Set<string>();
  let next = query.cursor;
  if (next) {
    seen.add(next);
  }
  let previous = 0n;
  for (const row of items) {
    if (
      (row.operation !== "assessment" &&
        row.operation !== "outcome" &&
        row.operation !== "feedback" &&
        row.operation !== "incident" &&
        row.operation !== "deleted") ||
      !validObjectVersion(row.object_version) ||
      !validID(row.assessment_id) ||
      !cursor(row.cursor, true) ||
      seen.has(row.cursor) ||
      !Number.isFinite(instant(row.recorded_at))
    ) {
      return false;
    }
    const version = BigInt(row.object_version);
    if (version <= previous) {
      return false;
    }
    previous = version;
    next = row.cursor;
    seen.add(next);
  }
  return data.next_cursor === next;
}

/**
 * The timeline covers the entire attempt, including operator feedback.
 * A null reference is meaningful, while an absent field would hide a
 * malformed record. Each timestamp must be a valid instant on its own.
 */
function validTimelineEvent(event: unknown): boolean {
  return (
    record(event) &&
    validText(event.type) &&
    Number.isFinite(instant(event.at)) &&
    Number.isFinite(instant(event.recorded_at)) &&
    (event.assessment_id === null || validID(event.assessment_id)) &&
    (event.source === null || validText(event.source)) &&
    (event.applied_decision === null || validDecision(event.applied_decision))
  );
}

/**
 * The gateway serializes the requested step and its siblings using the same
 * detail projection. Validate each score, breakdown and quality measurement
 * before attaching the attempt-wide timeline to the requested step.
 */
function validAssessmentStep(data: JsonObject): boolean {
  const quality = data.data_quality;
  if (
    !validAssessmentIdentity(data) ||
    !validList(data.evidence, record) ||
    !validText(data.message) ||
    !record(quality) ||
    !count(quality.known) ||
    !count(quality.applicable) ||
    quality.known > quality.applicable ||
    typeof quality.tor_conflict !== "boolean" ||
    typeof quality.campaign_truncated !== "boolean" ||
    ![quality.missing, quality.unavailable, quality.stale].every((entries) =>
      validList(entries, validText),
    )
  ) {
    return false;
  }

  /*
   * Validate the same risk representation in both the primary assessment and the detail
   * report. Keep missing measurements distinct from observed values when projecting the
   * report.
   */
  const risk = { ...data };
  if (data.primary_category === null) {
    delete risk.primary_category;
  }
  return validRiskBands(risk);
}

/**
 * Every related step belongs to the same business attempt and has its own
 * assessment ID. The timeline can reference additional steps outside the
 * selected date window, so it is checked separately from this collection.
 */
function validAssessment(query: ReportQuery, data: JsonObject): boolean {
  if (
    data.assessment_id !== query.assessment_id ||
    !validAssessmentStep(data) ||
    !Array.isArray(data.timeline) ||
    data.timeline.length > 5000 ||
    !validList(data.timeline, validTimelineEvent)
  ) {
    return false;
  }
  const seen = new Set([data.assessment_id]);
  return validList(data.related_steps, (step) => {
    if (
      !record(step) ||
      step.attempt_id !== data.attempt_id ||
      step.action !== data.action ||
      !validID(step.assessment_id) ||
      seen.has(step.assessment_id) ||
      !validAssessmentStep(step)
    ) {
      return false;
    }
    seen.add(step.assessment_id);
    return true;
  });
}

/**
 * Campaign detail counts every attempt in exactly one local calendar day.
 * Parse each date at midnight solely to validate the label. The application
 * time zone must not shift the label to a different reporting day.
 */
function validCampaign(query: ReportQuery, data: JsonObject): boolean {
  if (data.campaign_id !== query.campaign_id || !count(data.attempts) || !record(data.daily)) {
    return false;
  }
  let total = 0;
  for (const [day, attempts] of Object.entries(data.daily)) {
    if (!Number.isFinite(instant(day + "T00:00:00Z")) || !count(attempts)) {
      return false;
    }
    total += attempts;
  }
  return total === data.attempts;
}

/**
 * Match each snapshot to its requested method and input. An event receipt or an unrelated
 * report cannot satisfy a page read even if their shared metadata is valid.
 */
export function validSnapshot<M extends ReportMethod>(
  method: M,
  query: ReportQuery,
  data: JsonObject,
): data is Snapshots[M] {
  if (
    data.schema_version !== "reports-1" ||
    data.language !== query.language ||
    data.accuracy !== "exact" ||
    !validID(data.snapshot_id) ||
    !(instant(data.as_of) >= instant(data.data_until)) ||
    ("next_cursor" in data && !cursor(data.next_cursor, method === "changes")) ||
    (method !== "changes" && query.cursor !== undefined && data.next_cursor === query.cursor)
  ) {
    return false;
  }
  if (isPageMethod(method) || method === "changes" || "items" in data) {
    if (
      !Array.isArray(data.items) ||
      data.items.length > (query.page_size ?? 50) ||
      !data.items.every(record)
    ) {
      return false;
    }
    if (method === "changes") {
      return validChanges(query, data, data.items);
    }
    if (isPageMethod(method)) {
      return data.items.every((row) => validRow(method, query, row));
    }
  }
  if (method.startsWith("exports/")) {
    return validExport(method, query, data);
  }
  if (method === "assessment") {
    return validAssessment(query, data);
  }
  if (method === "campaign") {
    return validCampaign(query, data);
  }
  if (method === "catalog") {
    return validCatalog(data);
  }
  if (method === "summary" || method === "coverage") {
    const allAssessments = query.unit === "assessment" || query.basis === "all";
    /*
     * The coverage contract allows the server to omit comparison and
     * scope metadata. Supplied metadata still has to describe the exact
     * population requested. A summary always includes all four fields.
     */
    const scope = {
      unit: allAssessments ? "assessment" : "attempt",
      basis: allAssessments ? "all" : "initial",
      scale_version: "bands-1",
    };
    for (const [field, expected] of Object.entries(scope)) {
      if (method === "coverage" && !Object.hasOwn(data, field)) {
        continue;
      }
      if (data[field] !== expected) {
        return false;
      }
    }
    if (!validSummary(data)) {
      return false;
    }
    return Object.hasOwn(data, "previous") ? validSummary(data.previous) : method === "coverage";
  }
  return validMetrics(method, data);
}
