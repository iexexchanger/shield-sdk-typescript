import { validID } from "../../core/validation/values.js";
import { prepareMail } from "./mail-profile.js";
import type { Language } from "../../core/protocol/context.js";

import { type PublicMailPurpose, type MailIntakeJob, publicPurposes } from "./types.js";
export type { PublicMailPurpose, MailIntakeJob } from "./types.js";

/**
 * Produce a uniform acknowledgment for the requested language. Neither account existence
 * nor a local queue failure changes its public content.
 */
export function mailReceipt(language: Language = "en"): { status: "accepted"; message: string } {
  const message =
    language === "ru"
      ? "Если отправка доступна, письмо придёт на указанный адрес."
      : "If sending is available, you will receive an email at the address you provided.";
  return { status: "accepted" as const, message };
}

/**
 * Enqueue a public request without looking up the account. The controller must return the
 * same acknowledgment on callback failure and success, while a separate worker resolves
 * and contacts the recipient.
 */
export async function acceptPublicMail(
  address: string,
  salt: string,
  purpose: PublicMailPurpose,
  attempt: string,
  operation: string,
  enqueue: (job: MailIntakeJob) => Promise<unknown>,
  language: Language = "en",
): Promise<ReturnType<typeof mailReceipt>> {
  if (!publicPurposes.includes(purpose) || !validID(attempt) || !validID(operation)) {
    throw new Error("invalid_mail_context");
  }
  /*
   * Prepare the profile locally before queueing. Account lookup and network access belong in
   * the worker after the public response has been sent.
   */
  const features = prepareMail(address, salt, true, (message) => new Error(message));
  const job: MailIntakeJob = {
    attempt,
    operation_ref: operation,
    purpose,
    address_ref: features.address_ref,
    family_v2_ref: features.family_v2_ref,
    family_version: features.family_version,
    domain: features.domain,
  };
  await enqueue(job);
  return mailReceipt(language);
}
