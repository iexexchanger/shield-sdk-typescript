import type { RouteCode } from "../../core/protocol/routes.js";

/**
 * Server measurements for this visitor. Form duration is in milliseconds
 * and session age is in seconds. An absent count means the site did not
 * measure it. Send zero only when the measurement was actually zero.
 */
export interface Behavior {
  /**
   * Elapsed milliseconds between the observed start of the form
   * and its submission. Omit this field for a flow without a form.
   */
  form_duration_ms?: number;

  /**
   * Seconds elapsed since the server created this visitor session.
   * This observation may span more than one form visit.
   */
  session_age_seconds?: number;

  /**
   * Number of prior attempts measured by the application. A network
   * retry of the same submission does not create a new attempt.
   */
  previous_attempts?: number;

  /**
   * Completed orders known to the application for this visitor.
   * Preserve zero when history was checked and none were found.
   */
  completed_orders?: number;

  /**
   * Unpaid orders from the visitor's observed history. Keep this
   * separate from the live order count for an exchange operation.
   */
  unpaid_orders?: number;
}

/**
 * Caller-owned identity associated with a business operation. A guest can
 * use a temporary session reference. A recognized customer can supply an
 * account reference alone or link it to the current session.
 */
export type Actor = {
  /**
   * Actor category established by the handler. Assign this from trusted
   * application state before incorporating visitor-provided signals.
   */
  type: "guest" | "new" | "customer" | "user" | "partner";

  /**
   * Whether the site identified this actor as automated. Omit the flag
   * when no reliable automation measurement is available.
   */
  automated?: boolean;

  /**
   * Age of the identified account in days. A newly created account
   * can have age zero, whereas a visitor may have no account at all.
   */
  account_age_days?: number;
} & (
  | {
      /**
       * Server-issued visit identity. A guest can be screened before
       * an account exists by supplying this reference alone.
       */
      session_ref: string;

      /**
       * Account associated with the current visit, if already known.
       * Omit this field until the site has established that link.
       */
      user_ref?: string;
    }
  | {
      /**
       * Account identity for an action that may originate outside an
       * interactive visit, such as a trusted server operation.
       */
      user_ref: string;

      /**
       * Optional visit accompanying a recognized account. Keep its
       * identity separate from the longer-lived account reference.
       */
      session_ref?: string;
    }
);

/**
 * Identity, timing and step information for a durable attempt. The flow
 * links related steps, while the attempt ID identifies the action being
 * assessed. Preserve occurred_at when retrying the same submission and
 * supply an actor reference from trusted server state.
 */
export interface AssessmentContext {
  /**
   * Registered handler that produced the command. The selected route
   * must support the submitted business action.
   */
  route_code?: RouteCode;

  /**
   * Revision of the integration metadata on a routed request.
   * This is independent of the project policy bound to the connection.
   */
  schema_version?: 1;

  /**
   * SDK identifier attached when the command was prepared. Retain this
   * marker with stored commands across worker upgrades.
   */
  sdk_version?: string;

  /**
   * One-time transition reference available on an initial assessment.
   * Follow-up steps identify the preceding decision separately.
   */
  transition_ref?: string;

  /**
   * Stable operation identity selected by the site. Submit retries
   * with the original identifier and the same idempotency key.
   */
  attempt_id: string;

  /**
   * Groups related attempts within a workflow. Several decisions
   * can belong to one flow while retaining their own assessment IDs.
   */
  flow_id: string;

  /**
   * Original time of the business action in timestamp form. Queue
   * workers must retain this value when the request is delivered later.
   */
  occurred_at: string;

  /**
   * Application channel that received the action. A background worker
   * submitting a saved operation keeps that original channel.
   */
  channel: "web" | "mobile" | "mini_app" | "telegram" | "api";

  /**
   * Stage currently being assessed. Omission starts an initial check.
   * Subsequent stages must reference the preceding assessment.
   */
  step?: "initial" | "after_email" | "after_review";

  /**
   * Service identifier of the assessment that prompted verification
   * or review. Leave it out on the first step of a workflow.
   */
  previous_assessment_id?: string;

  /**
   * Reference issued for a completed review. Supply it only for an
   * after_review step together with the previous assessment ID.
   */
  approval_id?: string;

  /**
   * Aggregate measurements collected by the application. Omit this
   * section entirely if no behavioral fields were measured.
   */
  behavior?: Behavior;

  /**
   * Session or account identity for this operation. The screen helper
   * creates a transient guest when the caller omits the entire actor.
   */
  actor: Actor;
}
