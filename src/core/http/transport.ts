import { ShieldError } from "../../error.js";
import type { Credentials } from "../configuration/settings.js";
import { endpoints } from "../protocol/endpoints.js";
import type { Request } from "../protocol/operation.js";
import { readBounded } from "./response.js";

/**
 * The transport returns an undecoded, bounded document and the original metadata.
 * A null body signals an empty stream, an encoding failure or a rejected size limit.
 */
export interface WireReply {
  readonly response: Response;
  readonly raw: string | null;
}

/**
 * Send one POST to the connection's versioned endpoint with redirects
 * disabled. The same abort signal covers headers and the full response
 * stream. Convert transport exceptions to stable SDK codes because a
 * fetch error can contain the private destination or request metadata.
 */
export async function sendOnce(
  credentials: Credentials,
  request: Request,
  timeoutMs: number,
): Promise<WireReply> {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetch(credentials.baseUrl + "/v1/" + request.path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept-Language": request.language,
        Authorization: "Bearer " + credentials.apiKey,
        "X-Shield-Environment": credentials.environment,
        "Idempotency-Key": request.key,
      },
      redirect: "manual",
      signal,
      body: request.body,
    });
    const raw = await readBounded(response, signal, endpoints[request.path].family === "report");
    return { response, raw };
  } catch {
    const code = signal.aborted ? "deadline_exceeded" : "transport_failed";
    throw new ShieldError(code, 0, true, 0, request.language);
  }
}
