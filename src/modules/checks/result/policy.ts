import type { Decision } from "../../../core/protocol/context.js";

/**
 * Only an active policy can define a fallback for later temporary failures.
 * Shadow evaluations leave the application's admission rules unchanged.
 */
type Enforcement =
  | {
      /**
       * The active policy controls whether the protected action can
       * continue. Only a current allow passes the decision check.
       */
      readonly mode: "enforce";

      /**
       * Fallback for a temporary failure on the same project, action
       * and policy revision. Neither option authorizes the action.
       */
      readonly failure_policy?: "defer" | "deny";
    }
  | {
      /**
       * The recommendation is available for comparison. The application
       * retains responsibility for its own admission controls.
       */
      readonly mode: "shadow";

      /**
       * Observational policy cannot change the site's failure behavior.
       * Reject fallback instructions in this mode.
       */
      readonly failure_policy?: never;
    };

/**
 * A rate limit always supplies its own delay. Discriminating on decision
 * makes the interval available to callers without a separate presence check.
 */
type Recommendation =
  | {
      /**
       * Defer the protected operation according to the current policy.
       * This is a successful business response even when it limits work.
       */
      readonly decision: "limit";

      /**
       * Positive waiting interval in seconds for this business limit.
       * Transport-level retry delays on ShieldError use milliseconds.
       */
      readonly retry_after_seconds: number;
    }
  | {
      /**
       * Result for a step that has no rate limit. Review and verification
       * still require separate evidence before the action can proceed.
       */
      readonly decision: Exclude<Decision, "limit">;

      /**
       * No timer can turn a block or a challenge into an approval.
       * The service omits this field outside a limit decision.
       */
      readonly retry_after_seconds?: never;
    };

/**
 * Effective policy, its validity period and the reasons for this step.
 * Check the expiration again when committing an action after asynchronous
 * work, even if the report was fresh at the time of receipt.
 */
export type PolicyDecision = Enforcement &
  Recommendation & {
    /**
     * Time the service evaluated the step. Replaying an operation key
     * preserves this timestamp even if the response arrives much later.
     */
    readonly evaluated_at: string;

    /**
     * Exclusive validity deadline. At this instant checks.permits stops
     * accepting the report in both enforcement and shadow modes.
     */
    readonly expires_at: string;

    /**
     * Stable reasons behind the recommendation. Use these codes in
     * application logic so a translation change cannot alter processing.
     */
    readonly reason_codes: readonly string[];

    /**
     * Localized explanations supplied for the decision. They are for
     * display and may be omitted when no explanation is available.
     */
    readonly reason_messages?: readonly string[];
  };
