import { createHmac, randomBytes } from "node:crypto";
import { instant, validID } from "../../core/validation/values.js";
import type { Decision } from "../../core/protocol/context.js";
import type { Report } from "../checks/report.js";

import type { Admission, LocalSQL, ReserveTerms } from "./types.js";

/**
 * Resolve local fallback policy when the API is unavailable. A retry must preserve the
 * original request and unknown failures must never grant access.
 */
export function failureAction(policy: "defer" | "deny", failure: string): "wait" | "deny" {
  const temporary = ["unavailable", "timeout", "quota", "stale_policy", "backlog"];
  return policy === "defer" && temporary.includes(failure) ? "wait" : "deny";
}

/**
 * Track one reservation across channels. Each handler claims its own lease, while retries
 * share the immutable business operation and its original terms.
 */
export class ReserveIntent {
  readonly #project: string;
  readonly #reference: string;
  readonly #attempt: string;
  readonly #binding: string;
  readonly #actor: string;
  readonly #direction: string;
  readonly #recipient: string;
  readonly #units: string;
  readonly #deadline: number;
  readonly #claimant = randomBytes(16).toString("hex");

  /**
   * Derive a stable operation reference and an attempt ID tied to all
   * eight quote fields. Reconstructing an intent with the same terms and
   * secret preserves those identifiers while allocating a new claimant.
   */
  constructor(input: ReserveTerms, secret: string) {
    const terms = { ...input };
    const { project, operation, actor, quote, direction, recipient, units, valid_until } = terms;
    if (
      ![project, operation, actor, quote, direction, recipient].every(validID) ||
      Object.keys(terms).length !== 8 ||
      typeof secret !== "string" ||
      Buffer.byteLength(secret) < 32 ||
      typeof units !== "string" ||
      !/^[1-9][0-9]{0,17}$/.test(units) ||
      !Number.isSafeInteger(valid_until) ||
      valid_until < 1 ||
      valid_until > 253402300799
    ) {
      throw new TypeError("invalid_intent");
    }

    /**
     * The leading purpose label separates actor, recipient, operation
     * and quote references. All components were validated above so none
     * can inject the separator between adjacent fields.
     */
    const mac = (...parts: string[]) =>
      createHmac("sha256", secret).update(parts.join("\0")).digest("hex");
    this.#project = project;
    this.#direction = direction;
    this.#units = units;
    this.#deadline = valid_until;
    this.#actor = mac("actor-v1", project, actor);
    this.#recipient = mac("recipient-v1", project, recipient);
    this.#reference = "op_" + mac("operation-v1", project, operation);
    this.#attempt =
      "a_" +
      mac(
        "terms-v1",
        this.#reference,
        actor,
        quote,
        direction,
        recipient,
        units,
        String(valid_until),
      );
    this.#binding = mac("binding-v1", this.#attempt);
  }

  /**
   * Return only protocol references for an assessment. The local payment details, amount and
   * quote expiry must remain in the application's ledger.
   */
  fields() {
    return {
      attempt_id: this.#attempt,
      flow_id: this.#reference,
      action: "exchange.create" as const,
      exchange: {
        direction_ref: this.#direction,
        recipient_ref: this.#recipient,
        operation_ref: this.#reference,
      },
    };
  }

  /**
   * Claim the operation before calling Shield. Only a new claim or an authorized retry can
   * proceed, and the latter must reuse the stored bytes and operation key.
   */
  async claim(db: LocalSQL): Promise<string> {
    if (db.inTransaction) {
      throw new Error("claim_before_transaction");
    }
    return db.scalar("SELECT shield_client.claim($1,$2,$3,$4,$5,$6,$7,$8)", [
      this.#project,
      this.#reference,
      this.#binding,
      this.#actor,
      this.#direction,
      this.#units,
      this.#deadline,
      this.#claimant,
    ]);
  }

  /**
   * Check both identifiers and both deadlines before considering a hold.
   * An enforced challenge or review permits quoting only. A limit requires
   * waiting. Shadow mode leaves the site's balance and admission checks in
   * charge. The database still has to accept the hold.
   */
  admission(report: Report): Admission {
    const expires = instant(report.expires_at);
    if (
      report.attempt_id !== this.#attempt ||
      report.flow_id !== this.#reference ||
      report.action !== "exchange.create" ||
      !Number.isFinite(expires) ||
      expires <= Date.now() ||
      this.#deadline * 1000 <= Date.now() ||
      !["shadow", "enforce"].includes(report.mode)
    ) {
      return "deny";
    }
    const mapping: Record<Decision, Admission> = {
      allow: "hold",
      block: "deny",
      limit: "wait",
      verify_email: "quote",
      review: "quote",
    };
    if (!Object.hasOwn(mapping, report.decision)) {
      return "deny";
    }
    return report.mode === "shadow" ? "hold" : mapping[report.decision];
  }

  /**
   * Request a hold for 1 through 3,600 seconds inside the order transaction.
   * A non-hold admission is returned without issuing SQL. Otherwise check
   * the database result for held before committing a reserved order.
   */
  async hold(tx: LocalSQL, report: Report, order: string, seconds: number): Promise<string> {
    if (
      !tx.inTransaction ||
      !validID(order) ||
      !Number.isInteger(seconds) ||
      seconds < 1 ||
      seconds > 3600
    ) {
      throw new Error("invalid_hold");
    }
    const outcome = this.admission(report);
    if (outcome !== "hold") {
      return outcome;
    }
    return tx.scalar("SELECT shield_client.hold($1,$2,$3,$4,$5,$6,$7)", [
      this.#project,
      this.#reference,
      this.#binding,
      this.#claimant,
      order,
      Math.floor(instant(report.expires_at) / 1000),
      seconds,
    ]);
  }

  /**
   * Release an existing hold without admitting a new request. Resolve the order identity on
   * the server and commit the release with the terminal business event.
   */
  static async release(tx: LocalSQL, project: string, order: string): Promise<string> {
    if (!tx.inTransaction || !validID(project) || !validID(order)) {
      throw new Error("invalid_release");
    }
    return tx.scalar("SELECT shield_client.release($1,$2)", [project, order]);
  }
}
