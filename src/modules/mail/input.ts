import { validDomain, validID } from "../../core/validation/values.js";
import { choice, fingerprint, flag, matches } from "../../core/validation/schema.js";
import { familyVersion } from "./generated/mail-providers.js";

/**
 * OpenAPI counts Unicode code points in the raw input. The Unicode flag
 * preserves supplementary characters and rejects unpaired UTF-16 surrogates.
 */
function address(value: unknown): boolean {
  return typeof value === "string" && /^[^\uD800-\uDFFF]{1,4096}$/u.test(value);
}

/**
 * A pattern identifies a derived series within one provider. Supplying a
 * raw local part here would mix personal data with a private reference.
 */
function pattern(value: unknown): boolean {
  return typeof value === "string" && /^mp2_[a-f0-9]{32}$/.test(value);
}

/**
 * The same private profile can be inspected or assessed. Ownership and
 * rotation fields are legal only for business assessments.
 */
const mailFields = {
  domain: validDomain,
  address,
  address_ref: validID,
  previous_address_ref: fingerprint,
  verified: flag,
  generated_name_signal: choice("high", "low", "unknown"),
  family_version: choice(familyVersion),
  family_v2_ref: fingerprint,
  name_pattern: pattern,
  spelling_confirmed: flag,
};

/**
 * An inspection can observe a domain alone. Only a complete private
 * recipient can carry alias grouping, a name pattern or a prior reference.
 * An assessment may alternatively supply one explicit raw mailbox.
 */
export function validMailbox(value: unknown, inspection = false): boolean {
  if (!matches(value, mailFields)) {
    return false;
  }
  if (inspection && ("verified" in value || "previous_address_ref" in value)) {
    return false;
  }
  if ("address" in value) {
    return Object.keys(value).every(
      (name) => name === "address" || name === "verified" || name === "spelling_confirmed",
    );
  }
  if (!("domain" in value) || "family_version" in value !== "family_v2_ref" in value) {
    return false;
  }
  if (!("address_ref" in value)) {
    return inspection && !("name_pattern" in value || "family_version" in value);
  }
  return (
    !("previous_address_ref" in value) ||
    (fingerprint(value.address_ref) && value.previous_address_ref !== value.address_ref)
  );
}
