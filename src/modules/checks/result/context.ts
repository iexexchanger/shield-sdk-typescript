import type { Action } from "../../../core/protocol/context.js";
import type { RouteCode } from "../../../core/protocol/routes.js";
import type { AssessmentContext } from "../request-context.js";

/**
 * Correlation fields for a validated business response. The SDK compares
 * each echoed value with the submitted command before exposing the report.
 * An outcome recorded later has its own event ID and occurrence time.
 */
export interface ReportContext {
  /**
   * Service identifier for this evaluation. Use it to retrieve detail
   * or link a later event to the exact decision the site applied.
   */
  readonly assessment_id: string;

  /**
   * Application identifier for the business attempt. Preserve it when a
   * lost response requires resubmitting the original command.
   */
  readonly attempt_id: string;

  /**
   * Groups related work in one application flow. It can span multiple
   * assessments, so it cannot identify a particular decision by itself.
   */
  readonly flow_id: string;

  /**
   * Operation covered by this decision. A signup decision cannot serve
   * as permission to reserve funds or send a message.
   */
  readonly action: Action;

  /**
   * Stage evaluated by the service. A follow-up after verification or
   * review produces its own assessment within the original workflow.
   */
  readonly step: NonNullable<AssessmentContext["step"]>;

  /**
   * Application channel on which the protected action occurred. Keep
   * this value when reconciling events with per-channel counts.
   */
  readonly channel: AssessmentContext["channel"];

  /**
   * Server-selected entry point when route metadata was supplied.
   * Different handlers can perform the same business action.
   */
  readonly route_code?: RouteCode;

  /**
   * Revision of the integration metadata attached to the attempt.
   * This value is independent of the project's policy revision.
   */
  readonly schema_version?: 1;

  /**
   * SDK release recorded with the command. A replay can carry an older
   * release than the one currently installed on the delivery worker.
   */
  readonly sdk_version?: string;
}
