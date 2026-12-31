import { createHmac } from "node:crypto";
import { validID } from "../../core/validation/values.js";

/**
 * Derive a scoped identity only from claims that the server has already verified. This
 * helper cannot authenticate an incoming identity token.
 */
export function googleReference(
  secret: string,
  project: string,
  issuer: string,
  subject: string,
): string {
  if (
    typeof secret !== "string" ||
    Buffer.byteLength(secret) < 32 ||
    !validID(project) ||
    !["accounts.google.com", "https://accounts.google.com"].includes(issuer) ||
    typeof subject !== "string" ||
    !/^[\x21-\x7e]{1,255}$/.test(subject)
  ) {
    throw new TypeError("invalid_identity_context");
  }
  return createHmac("sha256", secret)
    .update("shield-identity-v1\0" + project + "\0https://accounts.google.com\0" + subject)
    .digest("hex");
}
