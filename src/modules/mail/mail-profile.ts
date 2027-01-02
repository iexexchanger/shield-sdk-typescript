import { createHmac } from "node:crypto";
import { generated } from "./name-signal.js";
import { parseMailbox, relayProviders } from "./mailbox.js";

/** Prepare the three server-side email observations without returning the original local part. */
export function prepareMail(
  address: string,
  salt: string,
  smtpUtf8: boolean,
  failure: (message: string) => Error,
): { domain: string; address_ref: string; generated_name_signal: "high" | "low" | "unknown" } {
  if (typeof salt !== "string" || Buffer.byteLength(salt) < 32) {
    throw failure("invalid_mail_input");
  }
  const { local, ascii, base } = parseMailbox(address, smtpUtf8, failure);
  const relay = relayProviders.has(ascii);
  const unsupported = !relay && /[^\p{ASCII}]/u.test(base);
  return {
    domain: ascii,
    address_ref: createHmac("sha256", salt)
      .update(local + "@" + ascii)
      .digest("hex"),
    generated_name_signal: unsupported ? "unknown" : !relay && generated(base) ? "high" : "low",
  };
}
