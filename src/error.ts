import { userMessage } from "./core/protocol/messages.js";
import type { Language } from "./core/protocol/context.js";

/**
 * A failed SDK operation. Use message as the technical code and userMessage
 * for localized display. When the outcome of a submission is unknown, retain the original
 * request and key until the application has reconciled that attempt.
 */
export class ShieldError extends Error {
  /**
   * Display text selected from the SDK's local catalog. A network failure
   * may contain the private URL, so raw exception text never appears here.
   */
  readonly userMessage: string;
  readonly #problem?: string;
  readonly #priorOutcomeUnknown: boolean;

  /**
   * Keep the HTTP status when it identifies a service failure. Zero covers
   * local errors and responses that cannot confirm success. The retry delay
   * is measured in milliseconds and only applies to retryable failures.
   */
  constructor(
    message: string,
    readonly status = 0,
    readonly retryable = false,
    readonly retryAfterMs = 0,
    readonly language: Language = "en",
    problem?: unknown,
    priorOutcomeUnknown = false,
  ) {
    super(message);
    this.#priorOutcomeUnknown = priorOutcomeUnknown;
    /*
     * A proxy response may echo part of the request. Retain only recognized technical
     * categories and obtain user-facing text from the local catalog.
     */
    if (
      typeof problem === "string" &&
      [
        "busy",
        "unavailable",
        "commit_unknown",
        "capacity_exceeded",
        "rate_limited",
        "policy_changed",
        "quota_exhausted",
      ].includes(problem)
    ) {
      this.#problem = problem;
    }
    this.userMessage = userMessage(message, status, language, retryable, this.quotaExhausted());
  }

  /**
   * Distinguish confirmed monthly quota exhaustion from a temporary limit. The HTTP status
   * alone cannot justify pausing all project traffic.
   */
  quotaExhausted(): boolean {
    return this.status === 429 && !this.retryable && this.#problem === "quota_exhausted";
  }

  /**
   * Preserve the last status and backoff when an earlier send may have
   * committed. A later rejection cannot settle that earlier operation.
   * The caller still needs the saved key and payload for reconciliation.
   *
   * @internal Used only for a retry of the same immutable request.
   */
  afterUnconfirmedAttempt(): ShieldError {
    return new ShieldError(
      this.message,
      this.status,
      this.retryable,
      this.retryAfterMs,
      this.language,
      this.#problem,
      true,
    );
  }

  /** Classify delivery only. Unconfirmed writes keep the same request key. */
  recoveryAction(): "retry" | "failed" | "reconcile" {
    if (this.#priorOutcomeUnknown) return "reconcile";
    if (this.status === 503 && (this.#problem === "unavailable" || this.#problem === "busy"))
      return this.retryable ? "retry" : "failed";
    if (
      this.status >= 500 ||
      ["transport_failed", "deadline_exceeded", "invalid_response"].includes(this.message)
    )
      return "reconcile";
    return this.retryable ? "retry" : "failed";
  }
}
