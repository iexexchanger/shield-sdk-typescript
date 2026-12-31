import type { JsonObject } from "../../core/validation/values.js";
import type { Decision, Language } from "../../core/protocol/context.js";
import type { RiskBreakdown } from "../checks/report.js";
import type { SummaryCounts } from "./summary.js";
import type { Catalog } from "./catalog.js";
import type { ReportMetrics } from "./metrics.js";
import type { AssessmentBrief, ReportRows } from "./rows.js";

/**
 * Common metadata describing one immutable view of the report data. Do not combine pages
 * with different snapshot identifiers.
 */
export interface ReportSnapshot extends JsonObject {
  schema_version: "reports-1";
  snapshot_id: string;
  language: Language;
  as_of: string;
  data_until: string;
  accuracy: "exact";
  next_cursor?: string;
}

/**
 * Reconciliation status and available evidence behind the current measurements. Consult
 * this metadata before interpreting missing totals.
 */
export interface DataQuality {
  known: number;
  applicable: number;
  missing: string[];
  unavailable: string[];
  stale: string[];
  tor_conflict: boolean;
  campaign_truncated: boolean;
}

/**
 * An observed event from any step of the attempt. An operator can label
 * the attempt without identifying a single assessment. Use at for the
 * business sequence and recorded_at for delivery and ingestion delays.
 */
export interface AssessmentTimelineEvent {
  type: string;
  at: string;
  recorded_at: string;
  assessment_id: string | null;
  source: string | null;
  applied_decision: Decision | null;
}

/**
 * Detail for a single assessment within an attempt. Unknown risk stays distinct
 * from a measured zero on the selected assessment as well as every related step.
 */
export type AssessmentStep = AssessmentBrief & {
  evidence: JsonObject[];
  message: string;
  data_quality: DataQuality;
  categories: string[];
  scale_version: "bands-1";
} & (
    | { assessment_status: "not_assessed"; risk: null }
    | {
        assessment_status: "complete" | "partial";
        risk: RiskBreakdown;
      }
  );

/**
 * Only the requested assessment carries the snapshot envelope. The timeline
 * describes the entire attempt and does not repeat on each related step.
 */
export type AssessmentSnapshot = ReportSnapshot &
  AssessmentStep & {
    related_steps: AssessmentStep[];
    timeline: AssessmentTimelineEvent[];
  };

/**
 * A page of report records within one snapshot. Continue with its opaque next cursor until
 * the server signals completion.
 */
export interface ReportPage<Item extends JsonObject = JsonObject> extends ReportSnapshot {
  items: Item[];
}

/**
 * Ordered updates since a previously committed position. Apply revisions atomically before
 * advancing the persisted feed cursor.
 */
export interface ChangePage extends ReportPage {
  has_more: boolean;
  items: (JsonObject & {
    operation: "assessment" | "outcome" | "feedback" | "incident" | "deleted";
    object_version: string;
    assessment_id: string;
    recorded_at: string;
    cursor: string;
  })[];
}

/**
 * Summary of the selected window and its reconciliation status. Preserve unavailable
 * percentages instead of replacing them with zero.
 */
export interface SummarySnapshot extends ReportSnapshot, SummaryCounts {
  unit: "attempt" | "assessment";
  basis: "initial" | "all";
  scale_version: "bands-1";
  previous: SummaryCounts;
}

/**
 * Coverage may omit scope and comparison fields. When present, these
 * describe the same population and scale as the corresponding summary.
 */
export type CoverageSnapshot = ReportSnapshot &
  SummaryCounts &
  Partial<Pick<SummarySnapshot, "unit" | "basis" | "scale_version" | "previous">>;

/**
 * Only a completed export has a file manifest. Checking the status narrows
 * all four metadata fields together, including a valid zero-byte download.
 */
export type ExportSnapshot = ReportSnapshot & {
  export_id: string;
  format: "csv" | "jsonl";
  expires_at: string;
} & (
    | {
        status: "ready";
        rows: number;
        bytes: number;
        sha256: string;
        encoding: "identity" | "gzip";
      }
    | {
        status: "queued" | "cancelled" | "failed";
        rows?: never;
        bytes?: never;
        sha256?: never;
        encoding?: never;
      }
  );

/**
 * Resource-specific return types for validated report snapshots. The method name selects
 * the exact projection that the caller may consume.
 */
export interface Snapshots {
  catalog: ReportSnapshot & Catalog;
  summary: SummarySnapshot;
  assessment: AssessmentSnapshot;
  campaign: ReportSnapshot & ReportRows["campaigns"] & { daily: Record<string, number> };
  changes: ChangePage;
  attempts: ReportPage<ReportRows["attempts"]>;
  campaigns: ReportPage<ReportRows["campaigns"]>;
  timeseries: ReportPage<ReportRows["timeseries"]>;
  breakdown: ReportPage<ReportRows["breakdown"]>;
  registrations: ReportSnapshot & ReportMetrics<"registrations">;
  mail: ReportSnapshot & ReportMetrics<"mail">;
  network: ReportSnapshot & ReportMetrics<"network">;
  exchange: ReportSnapshot & ReportMetrics<"exchange">;
  coverage: CoverageSnapshot;
  effectiveness: ReportSnapshot & ReportMetrics<"effectiveness">;
  usage: ReportSnapshot & ReportMetrics<"usage">;
  "exports/create": ExportSnapshot;
  "exports/status": ExportSnapshot;
  "exports/cancel": ExportSnapshot & { status: "cancelled" };
  "exports/download": ExportSnapshot & {
    status: "ready";
    data_base64: string;
  };
}
