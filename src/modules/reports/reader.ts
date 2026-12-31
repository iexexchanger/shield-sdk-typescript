import type { Pipeline } from "../../core/http/pipeline.js";
import type { Language } from "../../core/protocol/context.js";
import { ShieldError } from "../../error.js";
import { type ReportMethod, type ReportQuery, validReportQuery } from "./query.js";
import { validSnapshot } from "./snapshot.js";
import type { Snapshots } from "./types.js";

/**
 * Match the method, original selection and decoded response in the same
 * operation. The body preserves the report's chosen language. Export mutations
 * share these query rules and always require a persisted operation key.
 */
export function readReport<M extends Exclude<ReportMethod, "exports/download">>(
  session: Pipeline,
  method: M,
  query: ReportQuery,
  key?: string,
): Promise<Snapshots[M]> {
  return selectReport(session, method, query, key, (snapshot) => snapshot);
}

/**
 * Convert a verified snapshot within the original request deadline. Most
 * readers keep the snapshot, while an export worker needs the verified
 * binary file and should not decode the same payload twice.
 */
export function selectReport<M extends ReportMethod, Result>(
  session: Pipeline,
  method: M,
  query: ReportQuery,
  key: string | undefined,
  select: (snapshot: Snapshots[M], language: Language) => Result,
): Promise<Result> {
  return session.execute({
    path: `reports/${method}`,
    key,
    payload: () => ({ language: session.language, ...query }),
    validate: (fields) => validReportQuery(method, fields),

    /**
     * Validate the exact requested projection and identifiers before
     * exposing the response as the selected method’s snapshot type.
     */
    decode(reply, sent, language) {
      if (!validSnapshot(method, sent, reply)) {
        throw new ShieldError("invalid_response", 0, false, 0, language);
      }
      return select(reply, language);
    },
  });
}
