import { domainToASCII, domainToUnicode } from "node:url";
import { invalidName } from "./generated/mail-characters.js";

/**
 * Parsed mailbox for local scoring and alias grouping. The original local
 * part includes any tag, while base stops before the first plus sign.
 * Only the domain is converted to ASCII. Keep this intermediate data out
 * of a private assessment.
 */
export interface Mailbox {
  local: string;
  ascii: string;
  base: string;
  international: boolean;
}

/**
 * Exclude graphic characters that can obscure the structure of a mailbox. Apply the shared
 * profile consistently before generating aliases or scoring a local part.
 */
const forbiddenGraphics =
  /\u034f|\u115f|\u1160|[\u17b4-\u17b5]|[\u180b-\u180d]|\u180f|\u3164|[\ufe00-\ufe0f]|\uffa0|\ufffd|[\u{e0100}-\u{e01ef}]/u;

/**
 * Convert one domain to ASCII while preserving DNS boundaries. Node's URL parser can
 * normalize other host syntaxes, so its output alone cannot establish a valid mailbox
 * domain.
 */
function asciiDomain(domain: string): string {
  const mapped = domain.replace(/[\u04c0\u10a0-\u10c5\u1e9e\u2132\u2183]/gu, (ch) =>
    ch.toLowerCase(),
  );
  const ascii = domainToASCII(mapped + ".test");
  return ascii.endsWith(".test") ? ascii.slice(0, -5) : "";
}

/**
 * Enforce direction rules for Unicode and Punycode labels. When a domain contains
 * right-to-left characters, even numeric initial labels elsewhere must satisfy the
 * domain-wide requirements.
 */
function consistentDirection(ascii: string): boolean {
  if (!ascii.includes("xn--")) {
    return true;
  }
  const decoded = domainToUnicode(ascii + ".test");
  if (!decoded.endsWith(".test") || decoded.includes("\u1806")) {
    return false;
  }
  /*
   * Some Node versions return a malformed A-label untouched beside a valid decoded neighbor.
   * Require each xn-- label to decode and round-trip before examining character direction.
   */
  const unicode = decoded.slice(0, -5);
  if (
    unicode.split(".").some((label) => label.startsWith("xn--")) ||
    asciiDomain(unicode) !== ascii
  ) {
    return false;
  }
  /**
   * Use Unicode 16 classes R, AL and AN after excluding combining marks. Testing a whole
   * Arabic block would incorrectly include neutral characters and digits U+06F0 through
   * U+06F9.
   */
  const rtl = (label: string) =>
    /[\u0590-\u0605]|[\u0608\u060b\u060d]|[\u0610-\u0669]|[\u066b-\u06dd]|[\u06df-\u06e8]/u.test(
      label,
    ) ||
    /[\u06ea-\u06ef\u06fa-\u07f5\u07fa-\u08ff\ufb1d-\ufb28\ufb2a-\ufd3d]/u.test(label) ||
    /[\ufd50-\ufdce\ufdd0-\ufdfc\ufe70-\ufefc\u{10800}-\u{1091e}\u{10920}-\u{10b38}]/u.test(
      label,
    ) ||
    /[\u{10b40}-\u{10d6d}\u{10d6f}-\u{10fff}\u{1e800}-\u{1eeef}\u{1eef2}-\u{1eeff}]/u.test(label);
  const arabicNumber =
    /[\u0660-\u0669\u066b\u066c\u{10d30}-\u{10d39}\u{10d40}-\u{10d49}\u{10e60}-\u{10e7e}]/u;
  const labels = unicode.split(".").map((label) => label.replace(/\p{Mn}/gu, ""));
  if (!labels.some(rtl)) {
    return true;
  }
  for (const label of labels) {
    const [first] = label;
    if (!first || arabicNumber.test(first) || (!rtl(first) && !/^\p{L}/u.test(first))) {
      return false;
    }
    if (rtl(label) && !rtl(first)) {
      return false;
    }
  }
  return true;
}

/**
 * Validate the original byte lengths and mailbox syntax, then check the
 * converted domain at DNS label boundaries. International local parts
 * require an SMTPUTF8-capable sender. The caller supplies an error factory
 * so invalid addresses never have to appear in exception messages.
 */
export function parseMailbox(
  address: string,
  smtpUtf8: boolean,
  failure: (message: string) => Error,
): Mailbox {
  /*
   * Bound the original value before normalization. A long string cannot evade the input
   * limit merely because its normalized representation is shorter.
   */
  if (typeof address !== "string" || Buffer.byteLength(address) > 4096) {
    throw failure("invalid_mail_input");
  }
  const [local, domain, ...rest] = address.split("@");
  if (
    rest.length ||
    !local ||
    !domain ||
    Buffer.byteLength(local) > 64 ||
    invalidName.test(local) ||
    /[^\p{L}\p{M}\p{N}\p{P}\p{S}]/u.test(domain) ||
    /[<>()[\],:;\\"]/.test(local) ||
    /(^\.|\.\.|\.$)/.test(local) ||
    forbiddenGraphics.test(address) ||
    /[/%?#\\:]/.test(domain)
  ) {
    throw failure("invalid_mail_input");
  }
  const ascii = asciiDomain(domain);
  const labels = ascii.split(".");
  if (
    Buffer.byteLength(local + "@" + ascii) > 254 ||
    labels.length < 2 ||
    labels.some(
      (label) =>
        !/^[a-z0-9-]{1,63}$/.test(label) ||
        label.startsWith("-") ||
        label.endsWith("-") ||
        (!label.startsWith("xn--") && label.slice(2, 4) === "--"),
    ) ||
    /\.[0-9]+$/.test(ascii) ||
    !consistentDirection(ascii)
  ) {
    throw failure("invalid_mail_input");
  }
  const international = /[^\p{ASCII}]/u.test(local);
  if (international && !smtpUtf8) {
    throw failure("smtp_utf8_required");
  }
  const separator = local.indexOf("+");
  const base = separator < 0 ? local : local.slice(0, separator);

  return { local, ascii, base, international };
}

/**
 * These services assign random inbox names as a privacy feature. A relay
 * remains eligible for other checks, including recent abuse reports.
 */
export const relayProviders: ReadonlySet<string> = new Set([
  "private.icloud.com",
  "privaterelay.appleid.com",
  "mozmail.com",
  "duck.com",
  "simplelogin.com",
]);
