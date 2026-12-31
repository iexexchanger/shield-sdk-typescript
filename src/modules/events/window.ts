import type { AssessmentContext } from "../checks/request-context.js";
import type { EventMetadata } from "./metadata.js";

/**
 * Counts for a single completed UTC hour, channel and action. starts_at
 * identifies the beginning of the window. occurred_at records when the
 * summary was produced. Preserve both times and the counts during replay.
 */
export interface WindowEvent extends EventMetadata {
  /**
   * A closed hour summarizes one population. It cannot serve as a
   * business outcome for an individual attempt.
   */
  type: "integration.window";

  /**
   * Counts measured for the same action, channel and closed hour.
   * Preserve the original aggregate across delivery retries.
   */
  window: {
    /**
     * Channel whose attempts are represented by the window. Measurements
     * from a second channel belong in an independent aggregate.
     */
    channel: AssessmentContext["channel"];

    /**
     * UTC timestamp at the start of a completed hour. Use an exact
     * hour boundary so reconciliation can match the local journal.
     */
    starts_at: string;

    /**
     * Initial business attempts captured by the site. Count a request
     * only once even if transmission required several retries.
     */
    attempts: number;

    /**
     * Attempts that reached the submission stage. This population
     * bounds the counts of technical errors and applied decisions.
     */
    submitted: number;

    /**
     * Submitted attempts that encountered a technical problem. Keep
     * these separate from completed assessments that declined an action.
     */
    technical_errors: number;

    /**
     * Additional transmissions for existing attempts. This count can
     * increase without adding another business action.
     */
    retries: number;

    /**
     * Submitted attempts for which the handler applied a decision.
     * Receipt of a recommendation alone cannot increase this count.
     */
    applied: number;

    /**
     * Submitted attempts with a recorded completion. Reconcile this
     * value with the site's business records for the same period.
     */
    completed: number;
  };
}
