import { fingerprint } from "../../core/validation/schema.js";
import { isIP } from "node:net";
import { validWindow } from "./window.js";
import { validID } from "../../core/validation/values.js";
import type { Language } from "../../core/protocol/context.js";

/**
 * These named datasets are available to report readers and export jobs.
 * Catalog discovery and the change feed do not select a dataset.
 */
const methods = [
  "summary",
  "timeseries",
  "breakdown",
  "attempts",
  "assessment",
  "campaigns",
  "campaign",
  "registrations",
  "mail",
  "network",
  "exchange",
  "coverage",
  "effectiveness",
  "usage",
] as const;

/**
 * Filters and grouping expressions share a vocabulary. Individual
 * methods may further restrict how those dimensions can be combined.
 */
const dimensions = [
  "action",
  "stage",
  "step",
  "channel",
  "route",
  "mode",
  "sdk_version",
  "scale_version",
  "policy_version",
  "decision",
  "applied_decision",
  "outcome",
  "category",
  "provider",
  "network",
  "campaign_id",
  "assessment_status",
  "risk_band",
  "reason",
  "abuse_status",
] as const;

/**
 * Only these datasets support repeated reads of one stable snapshot.
 * The change feed uses a separate cursor representing publication order.
 */
const pageMethods = ["attempts", "campaigns", "timeseries", "breakdown"] as const;
/**
 * The same section names select a time series projection and determine which totals are
 * mandatory in its rows. Other reports always return a complete summary.
 */
export const sections = ["coverage", "risk_bands", "application", "outcomes"] as const;

/**
 * Known report identifiers shared by read and export validation. A resource may further
 * restrict the identifiers accepted for its operation.
 */
export type ReportName = (typeof methods)[number];

/**
 * Reports that support snapshot-bound cursor traversal. The separate change feed follows
 * publication order and has its own cursor semantics.
 */
export type PageMethod = (typeof pageMethods)[number];

/**
 * Share one set of cursor-based endpoints between the iterator and the response parser.
 * The change feed has independent ordering rules and is validated separately.
 */
export function isPageMethod(method: unknown): method is PageMethod {
  return pageMethods.some((page) => page === method);
}

/**
 * Closed set of report and export operations used by the internal dispatcher. Applications
 * should use the corresponding named resource method.
 */
export type ReportMethod =
  | ReportName
  | "catalog"
  | "changes"
  | "exports/create"
  | "exports/status"
  | "exports/cancel"
  | "exports/download";

/**
 * Supported filter or grouping key. Only values accepted by the selected report may be
 * used to narrow a query.
 */
export type ReportDimension = (typeof dimensions)[number];

/**
 * Date interval, time zone and optional filters used to select a report. Preserve the
 * original values when requesting subsequent pages.
 */
export interface SummaryQuery {
  from: string;
  to: string;
  timezone?: string;
  language?: Language;
  unit?: "attempt" | "assessment";
  basis?: "initial" | "all";
  filters?: Partial<Record<ReportDimension, readonly string[]>>;
  include?: readonly (typeof sections)[number][];
}

/**
 * Combined wire fields used by report and export validators. Individual methods reject
 * properties unrelated to the selected operation.
 */
export interface ReportQuery extends Partial<SummaryQuery> {
  group_by?: readonly ReportDimension[];
  interval?: "minute" | "hour" | "day";
  cursor?: string;
  page_size?: number;
  assessment_id?: string;
  campaign_id?: string;
  report?: ReportName;
  format?: "csv" | "jsonl";
  export_id?: string;
}

/**
 * Validate an opaque position according to its feed. Change cursors and snapshot page
 * cursors have different representations and cannot be interchanged.
 */
export function cursor(value: unknown, changes: boolean): value is string {
  if (typeof value !== "string") {
    return false;
  }
  return changes
    ? /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)
    : /^[a-f0-9]{128}$/.test(value);
}

/**
 * Validate the bounded set of distinct filter values. Explicitly reject mailbox and IP
 * strings to keep personal data out of reporting queries.
 */
function selection(list: unknown, allowed: readonly string[] | null, limit: number): boolean {
  return (
    Array.isArray(list) &&
    list.length <= limit &&
    new Set(list).size === list.length &&
    list.every(
      (value) =>
        typeof value === "string" &&
        value.length > 0 &&
        Buffer.byteLength(value) <= 128 &&
        value === value.trim() &&
        !/[\p{Cc}@]/u.test(value) &&
        !isIP(value) &&
        (!allowed || allowed.includes(value)),
    )
  );
}

/**
 * Validate the serialized request for the specific report method. Read and export
 * operations must enforce the same filter vocabulary and calendar bounds.
 */
export function validReportQuery(method: ReportMethod, parsed: ReportQuery): boolean {
  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    Object.values(parsed).includes(null)
  ) {
    return false;
  }
  const { language, ...query } = parsed;
  if (language !== "ru" && language !== "en") {
    return false;
  }
  if (method === "catalog") {
    return Object.keys(query).length === 0;
  }
  if (["exports/status", "exports/download", "exports/cancel"].includes(method)) {
    return Object.keys(query).length === 1 && fingerprint(query.export_id);
  }
  if (method === "exports/create") {
    if (
      !query.report ||
      !methods.includes(query.report) ||
      (query.format !== "csv" && query.format !== "jsonl") ||
      query.cursor !== undefined ||
      query.page_size !== undefined
    ) {
      return false;
    }
    method = query.report;
    delete query.report;
    delete query.format;
  }
  const size = query.page_size ?? 50;
  if (
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > 200 ||
    (query.cursor !== undefined && !cursor(query.cursor, method === "changes"))
  ) {
    return false;
  }
  delete query.page_size;
  delete query.cursor;
  if (method === "changes") {
    return Object.keys(query).length === 0;
  }
  if (!methods.some((name) => name === method)) {
    return false;
  }
  const single = method === "assessment" || method === "campaign";
  if (single) {
    const id = method === "assessment" ? "assessment_id" : "campaign_id";
    if (!validID(query[id])) {
      return false;
    }
    delete query[id];
  }
  /*
   * A usage report describes attributable billing units. Traffic filters cannot be applied
   * to it, whether displayed as a page or requested as an export.
   */
  if (method === "usage" && query.filters !== undefined) {
    return false;
  }
  if (
    (query.unit === "assessment" || query.basis === "all") &&
    !["summary", "breakdown", "timeseries", "assessment", "coverage"].includes(method)
  ) {
    return false;
  }
  const keys = [
    "from",
    "to",
    "timezone",
    "unit",
    "basis",
    "interval",
    "filters",
    "group_by",
    "include",
  ];
  if (
    !Object.keys(query).every((field) => keys.includes(field)) ||
    !validWindow(query, single) ||
    !["attempt", "assessment"].includes(query.unit ?? "attempt") ||
    !["initial", "all"].includes(query.basis ?? "initial") ||
    (query.unit === "attempt" && query.basis === "all") ||
    (query.unit === "assessment" && query.basis === "initial") ||
    !selection(query.group_by ?? [], dimensions, 2) ||
    !selection(query.include ?? [], sections, 4)
  ) {
    return false;
  }
  const filters = query.filters ?? {};
  return (
    typeof filters === "object" &&
    !Array.isArray(filters) &&
    Object.entries(filters).every(
      ([field, values]) =>
        dimensions.some((dimension) => dimension === field) &&
        selection(values, null, 20) &&
        values.length > 0,
    )
  );
}

/**
 * Date-bound report selection in the requested time zone. Use a cursor only for methods
 * that return paginated results.
 */
export type PeriodQuery = SummaryQuery &
  Pick<ReportQuery, "cursor" | "page_size" | "interval" | "group_by">;
