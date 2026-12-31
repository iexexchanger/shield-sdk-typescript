import { fingerprint } from "../../core/validation/schema.js";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { LocalSQL } from "../exchange/types.js";
import { validID } from "../../core/validation/values.js";

import { type MailContext, publicPurposes, servicePurposes } from "./types.js";
export type { MailContext } from "./types.js";

/**
 * Only these message purposes support a one-time user confirmation.
 * Sending another kind of notification cannot grant a confirmation right.
 */
const confirmable = new Set(["register", "exchange", "reset", "change", "restore"]);

/**
 * The budget reservation and outgoing job must roll back with the business change. Require
 * an application-owned transaction for both writes.
 */
function transaction(tx: LocalSQL): LocalSQL {
  if (tx.inTransaction !== true) {
    throw new Error("mail_transaction_required");
  }
  return tx;
}

/**
 * Manage a purpose-bound outbound message and any one-time confirmation. Persist its
 * budget and queue state on the site rather than trusting a browser-supplied receipt.
 */
export class MailPermit {
  /**
   * Stable reference for this exact message and expiry. Use it to
   * correlate dispatch and complaint records. Keep the confirmation
   * proof separate from this identifier.
   */
  readonly message: string;
  readonly #context: MailContext;
  readonly #accept: string;

  /**
   * Bind a recipient, purpose and validity period to a server-issued message. Use an
   * independent project secret to derive the confirmation proof.
   */
  constructor(input: MailContext, secret: string) {
    const context = { ...input };
    const { project, recipient, subject, operation, purpose, valid_until } = context;

    if (
      typeof secret !== "string" ||
      Buffer.byteLength(secret) < 32 ||
      ![project, subject, operation].every(validID) ||
      !fingerprint(recipient) ||
      ![...publicPurposes, ...servicePurposes].includes(purpose) ||
      !Number.isSafeInteger(valid_until) ||
      valid_until < 1 ||
      valid_until > 253402300799 ||
      Object.keys(context).length !== 6
    ) {
      throw new TypeError("invalid_mail_context");
    }

    const binding = [
      "mail-message-v1",
      project,
      recipient,
      subject,
      operation,
      purpose,
      String(valid_until),
    ].join("\0");
    this.#context = context;
    this.message = "em_" + createHmac("sha256", secret).update(binding).digest("hex");
    this.#accept = createHmac("sha256", secret)
      .update("mail-accept-v1\0" + this.message)
      .digest("hex");
    Object.freeze(this);
  }

  /**
   * Return the one-time confirmation value for registration, exchange,
   * reset, change or consent restoration. Other purposes raise an error.
   * Expose this value only through the intended recipient's message.
   */
  proof(): string {
    if (!confirmable.has(this.#context.purpose)) {
      throw new Error("mail_not_confirmable");
    }
    return this.#accept;
  }

  /**
   * Reserve only the public form's budget. Enqueue a new message in the application
   * transaction solely when this method returns the enqueue result.
   */
  async offer(tx: LocalSQL): Promise<string> {
    return this.#enqueue(tx, publicPurposes);
  }

  /**
   * Reserve a service message from a trusted payment, security or consent-restoration
   * workflow. A public form must not be able to select this path.
   */
  async offerService(tx: LocalSQL): Promise<string> {
    return this.#enqueue(tx, servicePurposes);
  }

  /**
   * Persist only a fingerprint of the confirmation proof. Changing the recipient or expiry
   * yields a new identity and invalidates reuse of the previous proof.
   */
  async #enqueue(tx: LocalSQL, allowed: readonly string[]): Promise<string> {
    const { project, recipient, purpose, operation, valid_until } = this.#context;
    if (!allowed.includes(purpose)) {
      throw new Error("mail_route_mismatch");
    }
    return transaction(tx).scalar("SELECT shield_client.offer_mail($1,$2,$3,$4,$5,$6,$7)", [
      project,
      recipient,
      purpose,
      operation,
      this.message,
      createHash("sha256").update(this.#accept).digest("hex"),
      valid_until,
    ]);
  }

  /**
   * Record the dispatch worker's successful handoff in its transaction.
   * A later provider receipt establishes delivery. Merely opening a
   * confirmation link must leave the dispatch state unchanged.
   */
  async sent(tx: LocalSQL): Promise<string> {
    return transaction(tx).scalar("SELECT shield_client.sent_mail($1,$2)", [
      this.#context.project,
      this.message,
    ]);
  }

  /**
   * Consume a proof after the caller has validated CSRF protection and an explicit user
   * action. Commit the account change in the same transaction as this one-time consumption.
   */
  async confirm(
    tx: LocalSQL,
    proof: string,
    method: string,
    explicit: boolean,
    csrf: boolean,
  ): Promise<boolean> {
    if (
      method !== "POST" ||
      explicit !== true ||
      csrf !== true ||
      !confirmable.has(this.#context.purpose) ||
      !fingerprint(proof) ||
      !timingSafeEqual(Buffer.from(this.#accept), Buffer.from(proof))
    ) {
      return false;
    }
    const result = await transaction(tx).scalar("SELECT shield_client.consume_mail($1,$2,$3)", [
      this.#context.project,
      this.message,
      createHash("sha256").update(proof).digest("hex"),
    ]);
    return result === "confirmed";
  }

  /**
   * Record a complaint only after authenticating the notification and matching it to the
   * original dispatch. Use the event time to account for delayed feedback.
   */
  static async pauseAfterTrustedComplaint(
    tx: LocalSQL,
    project: string,
    message: string,
    occurred: Date,
  ): Promise<string> {
    if (!validID(project) || !validID(message) || !Number.isFinite(occurred?.getTime())) {
      throw new TypeError("invalid_mail_complaint");
    }
    return transaction(tx).scalar("SELECT shield_client.pause_mail($1,$2,$3)", [
      project,
      message,
      occurred.toISOString(),
    ]);
  }
}
