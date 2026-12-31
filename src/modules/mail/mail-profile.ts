import { familyVersion, mailProviders } from "./generated/mail-providers.js";
import { createHmac } from "node:crypto";
import { generated } from "./name-signal.js";
import { parseMailbox, relayProviders } from "./mailbox.js";
import { variableMask } from "./mail-pattern.js";
import type { VersionedMail } from "./types.js";

export type { VersionedMail } from "./types.js";
export { sequentialMailSuffixes } from "./mail-pattern.js";

/**
 * Normalize only provider-supported aliases for grouping. Never substitute this derived
 * family name for the exact recipient supplied to the mail transport.
 */
function familyBase(local: string, domain: string, base: string, international: boolean): string {
  const exact = local + "@" + domain;
  if (international || !Object.hasOwn(mailProviders, domain) || local === base + "+") {
    return exact;
  }
  const rule = mailProviders[domain];
  if (!rule) return exact;
  switch (rule.mode) {
    case "gmail":
      if (/^[a-zA-Z0-9]+(?:\.[a-zA-Z0-9]+)*$/.test(base)) {
        return base.toLowerCase().replaceAll(".", "") + "@" + rule.canonical;
      }
      break;
    case "plus":
      if (/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(base)) {
        return base + "@" + rule.canonical;
      }
      break;
    case "yandex":
      if (/^[a-zA-Z0-9]+(?:[.-][a-zA-Z0-9]+)*$/.test(local)) {
        return local.toLowerCase().replaceAll(".", "-") + "@" + rule.canonical;
      }
      break;
  }
  return exact;
}

/**
 * Prepare private references and distinguish an invalid mailbox from one requiring
 * SMTPUTF8. Errors deliberately omit the address to protect the recipient in logs.
 */
export function prepareMail(
  address: string,
  salt: string,
  smtpUtf8: boolean,
  failure: (message: string) => Error,
): VersionedMail {
  if (typeof salt !== "string" || Buffer.byteLength(salt) < 32) {
    throw failure("invalid_mail_input");
  }
  const { local, ascii, base, international } = parseMailbox(address, smtpUtf8, failure);

  const relay = relayProviders.has(ascii);
  /*
   * Only the untagged name is scored. An international tag still requires SMTPUTF8,
   * but it does not change the evidence for an ASCII name.
   */
  const unsupported = !relay && /[^\p{ASCII}]/u.test(base);
  const signal = !relay && generated(base) ? "high" : "low";
  const mask =
    !relay && !international && local === base ? variableMask(base.toLowerCase()) : undefined;
  const seriesRef =
    mask &&
    createHmac("sha256", salt)
      .update("mail-series-v2\0" + ascii + "\0" + mask)
      .digest("hex")
      .slice(0, 32);
  return {
    domain: ascii,
    address_ref: createHmac("sha256", salt)
      .update(local + "@" + ascii)
      .digest("hex"),
    generated_name_signal: unsupported ? "unknown" : signal,
    ...(seriesRef ? { name_pattern: "mp2_" + seriesRef } : {}),
    family_version: familyVersion,
    family_v2_ref: createHmac("sha256", salt)
      .update(familyVersion + "\0" + familyBase(local, ascii, base, international))
      .digest("hex"),
  };
}
