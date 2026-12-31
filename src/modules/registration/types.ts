import type { entries, benefits } from "./context.js";

/**
 * Originating registration workflow. Keep this value bound to the server-issued session
 * throughout the attempt.
 */
export type RegistrationEntry = (typeof entries)[number];

/**
 * First restricted action requested after signup. Assess it using persisted account
 * evidence rather than a new anonymous form.
 */
export type RegistrationBenefit = (typeof benefits)[number];

/**
 * Context attached to a routed auth.register request. A signup can
 * optionally carry a reference to observed form steps. A privilege check
 * also identifies the requested benefit and the original signup attempt
 * so the server can match the account and mailbox.
 */
export type RegistrationContext = {
  entry: RegistrationEntry;
  sequence_ref?: string;
} & (
  | { stage: "signup" }
  | {
      stage: "privilege";
      benefit: RegistrationBenefit;
      origin_attempt_id: string;
      target_ref?: string;
    }
);

/**
 * Local coverage of signup evidence, returned alongside the assessment.
 * An unavailable origin, a directory with no matching prefix and a stale
 * directory need different operator responses. Keep these labels separate
 * from the evidence submitted to the API.
 */
export interface RegistrationDiagnostics {
  origin: "unavailable" | "measured";
  category: "unavailable" | "no_match" | "disabled" | "measured" | "stale";
  sequence: "measured" | "unavailable";
  form_duration_ms: "measured" | "unavailable";
  session_age_seconds: "measured" | "unavailable";
  previous_attempts: "measured" | "unavailable";
  reason?: string;
}
