import { createHash, randomBytes } from "node:crypto";
import { ShieldError } from "../../error.js";
import type { Language } from "./context.js";
import { captureInput, encodeDocument, requestLimit } from "./input.js";
import { endpoints, type ResourcePath } from "./endpoints.js";
import { knownKey, validID, type JsonObject } from "../validation/values.js";

/**
 * A feature supplies the body builder, input rules and response decoder
 * together. Only trusted SDK modules select an endpoint or interpret a reply.
 * Builders run once per logical call, including requests that are retried.
 */
export interface Operation<Result> {
  readonly path: ResourcePath;
  readonly key?: string | undefined;
  readonly language?: Language | undefined;

  /**
   * Read caller-owned fields exactly once inside the input error boundary.
   * The returned object is encoded before the transport can start.
   */
  readonly payload: () => object;

  /**
   * Inspect the JSON fields the service will actually see. Returning false
   * prevents any transmission, including the first attempt of a retry loop.
   */
  readonly validate: (fields: JsonObject) => boolean;

  /**
   * Bind a successful envelope to the submitted identifiers and selected
   * language. Reject mismatches here, outside the automatic retry loop.
   */
  readonly decode: (reply: JsonObject, sent: JsonObject, language: Language) => Result;
}

/**
 * Only these immutable primitives cross the transport boundary. A fetch retry
 * cannot re-read customer data or allocate a replacement operation key.
 */
export interface Request {
  readonly path: ResourcePath;
  readonly body: string;
  readonly key: string;
  readonly language: Language;
}

/**
 * Generate keys exclusively for read operations and content-addressed site
 * diagnostics. Creating or cancelling a report export is a mutation, so the
 * site's persisted key is mandatory even when the response was lost.
 */
function replayKey(
  path: ResourcePath,
  supplied: string | undefined,
  body: string,
): string | undefined {
  if (path === "diagnostics") {
    return "diag_" + createHash("sha256").update(body).digest("hex");
  }
  if (
    supplied === undefined &&
    endpoints[path].family === "report" &&
    path !== "reports/exports/create" &&
    path !== "reports/exports/cancel"
  ) {
    return "read_" + randomBytes(20).toString("hex");
  }
  return supplied;
}

/**
 * Seal a single operation before any I/O. Preserve the final document for
 * receipt matching and derive the HTTP language from that same validated
 * snapshot whenever the caller selected a report-specific language.
 */
export function prepare<Result>(operation: Operation<Result>, fallback: Language) {
  const { path, language = fallback } = operation;
  if (language !== "en" && language !== "ru") {
    throw new ShieldError("invalid_configuration", 0, false, 0, fallback);
  }
  if (!knownKey(endpoints, path)) {
    throw new ShieldError("invalid_payload", 0, false, 0, language);
  }
  const { body, fields } = captureInput(language, () =>
    encodeDocument(
      operation.payload(),
      operation.validate,
      path === "diagnostics" ? 8192 : requestLimit,
    ),
  );
  const selected =
    fields.language === "ru" || fields.language === "en" ? fields.language : language;
  const key = replayKey(path, operation.key, body);
  if (!validID(key)) {
    throw new ShieldError("invalid_idempotency_key", 0, false, 0, selected);
  }
  const request: Request = Object.freeze({ path, body, key, language: selected });
  return { request, fields };
}
