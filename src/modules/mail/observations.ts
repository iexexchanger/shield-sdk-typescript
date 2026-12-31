import type { CheckStatus } from "../../core/validation/observation.js";

/**
 * Measurements captured before a protection step. Fields ending in _bp
 * use basis points. Selected relationship counts use -1 when a source is
 * missing. Preserve those sentinels when calculating coverage or averages.
 */
export interface MailAliasFeatures {
  /**
   * Schema that defines these counters and scales. Compare feature
   * values only across observations with a compatible revision.
   */
  readonly version: "alias-window-v1";

  /**
   * Reference instant for the rolling observation windows. It can
   * differ from the time at which a worker receives the report.
   */
  readonly at: string;

  /**
   * Distinct variants newly observed in the current ten-minute window.
   * Use the previous window to interpret changes in activity.
   */
  readonly new_variants_10m: number;

  /**
   * Variant count for the preceding interval. An explicit zero
   * records a quiet period for this family.
   */
  readonly previous_variants_10m: number;

  /**
   * Attempts attributable to the measured session over ten minutes.
   * A negative sentinel indicates missing session attribution.
   */
  readonly session_attempts_10m: number;

  /**
   * Distinct sources represented during the interval. Preserve the
   * unavailable marker when source coverage is incomplete.
   */
  readonly sources_10m: number;

  /**
   * Number of distinguishable recipient references in the window.
   * The service reports a count without returning private addresses.
   */
  readonly recipients_10m: number;

  /**
   * Distinct sessions associated with this activity. Several attempts
   * in the same session contribute only one session identity.
   */
  readonly sessions_10m: number;

  /**
   * Forms represented in the ten-minute interval. This count helps
   * distinguish activity confined to one form from a wider series.
   */
  readonly forms_10m: number;

  /**
   * Distinct message purposes linked to this family in the interval.
   * The same recipient can participate in more than one workflow.
   */
  readonly purposes_10m: number;

  /**
   * Share represented by new variants in basis points. A value of
   * 10,000 represents the entire measured population.
   */
  readonly new_share_bp: number;

  /**
   * Signed change in activity on the basis-point scale. A negative
   * value can describe a decline and must retain its sign.
   */
  readonly velocity_bp: number;

  /**
   * Session repetition on the basis-point scale. The unavailable
   * marker is distinct from a measured absence of repeats.
   */
  readonly session_repeat_bp: number;

  /**
   * Longer-term load over 72 hours. This aggregate can exceed the
   * 10,000 basis points used for an ordinary percentage.
   */
  readonly load_72h_bp: number;
}

/**
 * Counts and coverage for a single alias family. Check the grouping
 * version and coverage before comparing two windows. A saturated window
 * may omit distinct variants even when attempts were counted.
 */
export interface MailAliases {
  /**
   * Grouping revision used for this mailbox family. An unavailable
   * grouping cannot establish that two recipients are unrelated.
   */
  readonly version: "family-v2" | "unavailable";

  /**
   * Distinct aliases observed during the short window. Repeated
   * attempts with one variant may increase only the attempt count.
   */
  readonly variants_10m: number;

  /**
   * Attempts linked to the family over ten minutes. Interpret this
   * alongside the count of distinct recipient spellings.
   */
  readonly attempts_10m: number;

  /**
   * Distinct variants observed across the daily window. The count
   * includes activity outside the most recent ten minutes.
   */
  readonly variants_24h: number;

  /**
   * Stage reached by alias protection. A proposal can be recorded
   * without being applied to the effective assessment decision.
   */
  readonly status:
    | "unavailable"
    | "normal"
    | "observed"
    | "proposed"
    | "applied"
    | "covered"
    | "paused";

  /**
   * Technical explanation for the identified alias pattern. Keep this
   * separate from the action requested by the application.
   */
  readonly reason?:
    | "MAIL_ALIAS_SERIES"
    | "MAIL_ALIAS_REGISTRATION"
    | "MAIL_ALIAS_RESERVE"
    | "MAIL_ALIAS_SEND"
    | "MAIL_ALIAS_SOURCE"
    | "MAIL_ALIAS_DISTRIBUTED"
    | "MAIL_ALIAS_SLOW";

  /**
   * Provider registry revision used for grouping. A rule change can
   * affect the membership of a previously observed mailbox family.
   */
  readonly registry_revision?: number;

  /**
   * Completeness of the observed window. A saturated or interrupted
   * query can undercount the number of distinct variants.
   */
  readonly coverage?: "exact" | "saturated" | "deadline" | "timeout" | "error" | "missing";

  /**
   * Additional measurements for this observation window. Their
   * absence leaves only the aggregate family counters available.
   */
  readonly features?: MailAliasFeatures;
}

/**
 * One mailbox signal with its source, reason and optional follow-up time.
 * Use observed_at to judge freshness and recheck_at to schedule another
 * lookup. A successful routing check alone cannot verify mailbox ownership.
 */
export interface MailObservation {
  /**
   * Aspect of the mailbox evaluated by the service. A response can
   * contain at most one observation for each category.
   */
  readonly category:
    | "syntax"
    | "route"
    | "generation"
    | "service"
    | "delivery"
    | "ownership"
    | "abuse";

  /**
   * Whether the signal was measured and what the check found.
   * Preserve disabled and unavailable states when reporting coverage.
   */
  readonly status: CheckStatus;

  /**
   * Source responsible for this observation. Use the source together
   * with its revision when investigating changes in classification.
   */
  readonly source: string;

  /**
   * Machine-readable explanation of this specific mailbox signal.
   * The complete business decision has its own reasons.
   */
  readonly reason: string;

  /**
   * Suggested response to the mailbox observation. Apply the site's
   * policy before taking an action such as changing a recipient.
   */
  readonly action?:
    | "wait"
    | "review"
    | "verify_ownership"
    | "correct_address"
    | "suspend"
    | "check_consent"
    | "refresh_route";

  /**
   * Time the original source captured the evidence. It can predate
   * the inspection that included this observation.
   */
  readonly observed_at?: string;

  /**
   * Suggested time for obtaining another measurement. This field
   * cannot extend the validity of a business decision.
   */
  readonly recheck_at?: string;

  /**
   * Revision of the rule or data source that supplied the signal.
   * It is independent of the project policy version.
   */
  readonly source_version?: string;
}
