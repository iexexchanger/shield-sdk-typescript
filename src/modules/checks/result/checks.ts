import type { Confidence, LocalizedResponse } from "../../../core/protocol/context.js";
import type { CheckStatus } from "../../../core/validation/observation.js";
import type { MailAliases, MailObservation } from "../../mail/observations.js";
import type { MailSeries } from "../../mail/types.js";

/**
 * How one policy check evaluated its input. A missing measurement differs
 * from a measured zero. Use the final report decision for admission even
 * when a check describes an intervention of its own.
 */
export interface Check {
  /**
   * Stable identifier of the signal being evaluated. Use this value
   * to compare observations across different response languages.
   */
  readonly id: string;

  /**
   * Indicates whether the check ran, matched or could not be measured.
   * Unavailable evidence cannot be counted as a pass.
   */
  readonly status: CheckStatus;

  /**
   * Machine-readable explanation for this observation. It describes the
   * individual signal independently of the report's decision reasons.
   */
  readonly reason: string;

  /**
   * Policy effect attributed to this signal before the service combines
   * the results of other checks and applies any exceptions.
   */
  readonly effect: string;

  /**
   * Localized explanation for this check. Display it alongside the
   * status when investigating how the observation was interpreted.
   */
  readonly message: string;

  /**
   * Quality of the individual observation. Its source may be stale
   * even when other checks have reliable evidence.
   */
  readonly confidence?: Confidence;

  /**
   * Identifier of the data source that supplied this observation.
   * A local rule may have no associated provider.
   */
  readonly source?: string;

  /**
   * Revision of the source data or algorithm used by this check.
   * Retain it when comparing results across provider updates.
   */
  readonly source_version?: string;

  /**
   * Time the underlying source was refreshed. It may precede the time
   * at which this particular check ran.
   */
  readonly source_updated_at?: string;

  /**
   * Possible correction for the mailbox domain. Ask the user to
   * confirm the spelling before changing the delivery destination.
   */
  readonly suggested_domain?: string;

  /**
   * Configured boundary for this check. Interpret it in the same
   * unit as the reported observation.
   */
  readonly threshold?: number;

  /**
   * Value measured for the current input or window. An explicit zero
   * records a measurement that was actually taken.
   */
  readonly observed?: number;

  /**
   * Signal weight before correlated observations are combined.
   * Individual weights need not add up to the capped risk score.
   */
  readonly points?: number;

  /**
   * Length of the observation window in seconds. Counts collected over
   * different intervals may describe different rates of activity.
   */
  readonly window_seconds?: number;

  /**
   * Pause associated with this check in seconds. A business-level limit
   * uses the separate retry_after_seconds field on the report.
   */
  readonly pause_seconds?: number;
}

/**
 * Evidence shared by business assessments and standalone inspections.
 * A valid response always includes at least one observation under the
 * expected policy revision, even when a source was unavailable.
 */
export interface CheckResults extends LocalizedResponse {
  /**
   * Project revision used for the evaluation. A different revision
   * causes the SDK to reject the response before it reaches the caller.
   */
  readonly policy_version: number;

  /**
   * Ordered, nonempty observations for this evaluation. The list and
   * each entry are frozen with the surrounding response.
   */
  readonly checks: readonly [Check, ...Check[]];

  /**
   * Mailbox observations grouped by category. A routing recommendation
   * can inform the sender without establishing recipient ownership.
   */
  readonly mail_evidence?: readonly MailObservation[];

  /**
   * Activity attributed to a versioned mailbox family. Check coverage
   * before comparing distinct aliases across measurement windows.
   */
  readonly mail_aliases?: MailAliases;

  /**
   * Observed mail-domain series and its supporting counts. A proposed
   * intervention in this observation cannot authorize an application action.
   */
  readonly mail_wave?: MailSeries;
}

/**
 * Standalone response to checks.email or checks.ip. It documents the
 * signal as observed at one instant, without a business attempt, decision
 * or authorization period.
 */
export interface Inspection extends CheckResults {
  /**
   * Service-issued identifier for this standalone inspection. Keep it
   * separate from an assessment ID when correlating support records.
   */
  readonly check_id: string;

  /**
   * Time the service evaluated this address or mailbox. Cached source
   * measurements may have an earlier update timestamp.
   */
  readonly checked_at: string;
}
