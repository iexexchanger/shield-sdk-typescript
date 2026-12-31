/**
 * Locale used for the request and for SDK error messages. A per-call
 * override applies to that request and all its retries without changing
 * the language selected for other calls on the same connection.
 */
export type Language = "en" | "ru";

/**
 * Text supplied by the service together with its language. Use codes,
 * identifiers and decision fields for application logic so that translation
 * changes cannot alter the handling of an assessment or receipt.
 */
export interface LocalizedResponse {
  /**
   * Locale selected for this response. Per-request overrides remain
   * local to the call that produced the message.
   */
  readonly language: Language;

  /**
   * Human-readable explanation in the selected language. Branch on
   * stable codes so translations cannot change application behavior.
   */
  readonly message: string;
}

/**
 * Business operation being evaluated. Choose it in the server handler.
 * Registration and exchange creation can each start with a single visitor
 * signal. Mail dispatch always requires a recipient.
 */
export type Action = "exchange.create" | "auth.register" | "email.send";

/**
 * The policy's recommendation for this step. Enforced review and email
 * verification require follow-up evidence. A limit carries a delay in
 * seconds. Check the mode and expiration again immediately before commit.
 */
export type Decision = "allow" | "block" | "review" | "verify_email" | "limit";

/**
 * In enforce mode, only a fresh allow passes the Shield decision check.
 * In shadow mode, record the recommendation and continue applying the
 * site's own admission rules. Both modes require a current response.
 */
export type Mode = "enforce" | "shadow";

/**
 * Reported strength of the evidence supporting the assessment. It does not describe the
 * probability that a customer committed abuse.
 */
export type Confidence = "low" | "medium" | "high";

/**
 * Identify the SDK release in assessments and delivery diagnostics. Keep this
 * identifier separate from the API contract version and the host application's
 * version so the same attempt can be reconciled across deployments.
 */
export const integrationSDK = "ts_1_0_0";
