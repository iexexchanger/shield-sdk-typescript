import { createHmac, timingSafeEqual } from "node:crypto";
import { uniqueFields } from "../../core/protocol/json.js";
import { record, validID } from "../../core/validation/values.js";

/**
 * Delivery system identity used to verify a callback. Select its credentials from trusted
 * configuration rather than fields supplied by the sender.
 */
interface Source {
  secret: Uint8Array;
  installation: string;
  provider: string;
}

/**
 * Scope references to a validated installation and delivery provider. A webhook from one
 * sender must never confirm an event belonging to a different sender.
 */
function prefix(source: Source): string {
  if (
    !(source.secret instanceof Uint8Array) ||
    source.secret.length < 32 ||
    !validID(source.installation) ||
    !validID(source.provider)
  ) {
    throw new Error("invalid_delivery_source");
  }
  return ["shield-delivery-v1", source.installation, source.provider, ""].join("\n");
}

/**
 * Derive a purpose-specific reference under the configured provider and installation. A
 * message identifier cannot double as an unrelated delivery event.
 */
function digest(source: Source, kind: string, value: unknown): string {
  if (typeof value !== "string" || !/^[!-~]{1,256}$/.test(value)) {
    throw new Error("invalid_delivery_reference");
  }
  return createHmac("sha256", source.secret)
    .update(prefix(source) + kind + ":" + value)
    .digest("hex");
}

/**
 * Produce the reference used to correlate a dispatch with its delivery webhook. Keep the
 * original message identifier in the sender's private records.
 */
export function deliveryMessageDigest(source: Source, id: string): string {
  return digest(source, "message", id);
}

/**
 * Inspect the timestamp's original JSON token before conversion to a number. A fractional
 * wire value can otherwise round to an acceptable integer.
 */
function hasIntegerTime(json: string): boolean {
  const structure = json.replace(/"(?:[^"\\]|\\.)*"/gs, "");
  const numbers = structure.match(/-?\d[\d.eE+-]*/g);
  return numbers?.length === 1 && /^[1-9]\d*$/.test(numbers[0] ?? "");
}

/**
 * Verify the signed request within the five-minute acceptance window.
 * Keep the provider's occurrence time distinct from delivery time.
 * Correlate message_digest with a stored dispatch and use event_ref to
 * suppress duplicate provider notifications in the application's ledger.
 */
export function verifyDeliveryWebhook(
  source: Source,
  timestamp: string,
  signature: string,
  body: Uint8Array,
) {
  const now = Math.floor(Date.now() / 1000);
  const context = prefix(source);
  if (
    !(body instanceof Uint8Array) ||
    body.length > 4096 ||
    typeof timestamp !== "string" ||
    !/^[1-9][0-9]{9}$/.test(timestamp) ||
    Math.abs(now - Number(timestamp)) > 300 ||
    typeof signature !== "string" ||
    !/^v1=[a-f0-9]{64}$/.test(signature)
  ) {
    throw new Error("untrusted_delivery");
  }
  const signed = createHmac("sha256", source.secret)
    .update(context + timestamp + "\n")
    .update(body)
    .digest();
  if (!timingSafeEqual(signed, Buffer.from(signature.slice(3), "hex"))) {
    throw new Error("untrusted_delivery");
  }
  try {
    const json = new TextDecoder("utf8", { fatal: true, ignoreBOM: true }).decode(body);
    if (!uniqueFields(json) || !hasIntegerTime(json)) {
      throw new Error();
    }
    const value: unknown = JSON.parse(json);
    if (
      !record(value) ||
      !["message_id", "event_id", "occurred_at", "result"].every((k) => Object.hasOwn(value, k)) ||
      Object.keys(value).some(
        (k) => !["message_id", "event_id", "occurred_at", "result", "code"].includes(k),
      ) ||
      typeof value.occurred_at !== "number" ||
      typeof value.result !== "string" ||
      !Number.isSafeInteger(value.occurred_at) ||
      value.occurred_at < 1 ||
      value.occurred_at > now ||
      !["delivered", "complaint", "bounce", "spf", "dkim", "dmarc", "reputation"].includes(
        value.result,
      ) ||
      (value.result === "bounce") !== Object.hasOwn(value, "code") ||
      (value.result === "bounce" &&
        (typeof value.code !== "string" || !/^[45]\.[0-7]\.[0-9]{1,3}$/.test(value.code)))
    ) {
      throw new Error();
    }
    return {
      message_digest: digest(source, "message", value.message_id),
      event_ref: digest(source, "event", value.event_id),
      occurred_at: value.occurred_at,
      result: value.result,
      ...(typeof value.code === "string" ? { code: value.code } : {}),
    };
  } catch {
    throw new Error("invalid_delivery");
  }
}
