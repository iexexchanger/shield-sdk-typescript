import { benefits } from "./context.js";
import type { RegistrationBenefit } from "./types.js";

/**
 * Persist the initial privilege policy alongside the first attempt. Retried requests must
 * reuse its original review window and authorization rules.
 */
export class PrivilegePolicy {
  /**
   * Configure the benefit, responsible owner and maximum wait for a privilege review.
   * Invalid expiry and failure settings are rejected before any request begins.
   */
  constructor(
    readonly benefit: RegistrationBenefit,
    readonly owner = "operations",
    readonly seconds = 3600,
    readonly failure: "retry" | "review" = "retry",
    readonly manual = false,
  ) {
    if (
      !benefits.includes(benefit) ||
      typeof owner !== "string" ||
      !/^[a-z][a-z0-9_-]{0,39}$/.test(owner) ||
      !Number.isSafeInteger(seconds) ||
      seconds < 30 ||
      seconds > 86400 ||
      !["review", "retry"].includes(failure) ||
      typeof manual !== "boolean"
    ) {
      throw new RangeError("invalid_privilege_policy");
    }
    Object.freeze(this);
  }

  /**
   * Select the next step using elapsed seconds since the original request.
   * An expired deadline takes priority over manual review and retry policy.
   * A check result means the caller may initiate the privilege assessment.
   * Only the resulting decision can advance that request.
   */
  route(elapsed: number, reviewed: boolean, unavailable: boolean) {
    if (
      !Number.isSafeInteger(elapsed) ||
      elapsed < 0 ||
      typeof reviewed !== "boolean" ||
      typeof unavailable !== "boolean"
    ) {
      throw new RangeError("invalid_privilege_elapsed");
    }
    if (elapsed >= this.seconds) {
      return "deadline_review";
    }
    if (this.manual && !reviewed) {
      return "owner_required";
    }
    if (unavailable) {
      return this.failure === "review" ? "failure_review" : "retry";
    }
    return "check";
  }
}
