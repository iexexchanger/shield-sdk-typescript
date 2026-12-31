import { createHash } from "node:crypto";
import { ShieldError } from "../../error.js";
import type { Language } from "../../core/protocol/context.js";
import { fingerprint, integer } from "../../core/validation/schema.js";
import { instant, type JsonObject } from "../../core/validation/values.js";
import type { ReportMethod, ReportQuery } from "../reports/query.js";
import type { Snapshots } from "../reports/types.js";

const count = integer();

/**
 * Validate job identity, status and the metadata required for this operation. A ready
 * download must carry a file that can be checked against its manifest.
 */
export function validExport(
  method: ReportMethod,
  query: ReportQuery,
  receipt: JsonObject,
): boolean {
  if (
    !fingerprint(receipt.export_id) ||
    (query.export_id && receipt.export_id !== query.export_id) ||
    (receipt.format !== "csv" && receipt.format !== "jsonl") ||
    (query.format && receipt.format !== query.format) ||
    !Number.isFinite(instant(receipt.expires_at)) ||
    typeof receipt.status !== "string" ||
    !["ready", "queued", "failed", "cancelled"].includes(receipt.status)
  ) {
    return false;
  }
  /*
   * Cancelling a job returns its final state. A stale status response
   * for the same identifier cannot confirm that the file was removed.
   * Only a ready job has an authoritative file manifest.
   */
  if (method === "exports/cancel" && receipt.status !== "cancelled") {
    return false;
  }
  if (receipt.status !== "ready") {
    return (
      method !== "exports/download" &&
      !["data_base64", "rows", "bytes", "sha256", "encoding"].some((field) =>
        Object.hasOwn(receipt, field),
      )
    );
  }
  if (
    !count(receipt.rows) ||
    !count(receipt.bytes) ||
    receipt.bytes > 8388608 ||
    !fingerprint(receipt.sha256) ||
    (receipt.encoding !== "gzip" && receipt.encoding !== "identity")
  ) {
    return false;
  }
  if (method !== "exports/download") {
    return !Object.hasOwn(receipt, "data_base64");
  }
  return typeof receipt.data_base64 === "string";
}

/**
 * Decode only the bytes covered by the job manifest. Reject mismatched
 * lengths before allocating a buffer. Check the canonical spelling because
 * Node can decode whitespace and URL-safe variants of ordinary Base64.
 */
export function downloadBytes(receipt: Snapshots["exports/download"], language: Language): Buffer {
  const { data_base64: encoded, bytes, sha256 } = receipt;

  if (encoded.length !== 4 * Math.ceil(bytes / 3)) {
    throw new ShieldError("invalid_response", 0, false, 0, language);
  }

  const file = Buffer.from(encoded, "base64");
  if (
    file.length !== bytes ||
    file.toString("base64") !== encoded ||
    createHash("sha256").update(file).digest("hex") !== sha256
  ) {
    throw new ShieldError("invalid_response", 0, false, 0, language);
  }

  return file;
}
