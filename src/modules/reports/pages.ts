import type { Pipeline } from "../../core/http/pipeline.js";
import { ShieldError } from "../../error.js";
import type { Snapshots } from "./types.js";
import { isPageMethod, type PageMethod, type ReportQuery } from "./query.js";
import { readReport } from "./reader.js";

/**
 * Issue requests only as the consumer asks for pages. Each traversal owns
 * its cursor history, snapshot identity and a private copy of the selection.
 */
export async function* iteratePages<M extends PageMethod>(
  session: Pipeline,
  method: M,
  params: ReportQuery | undefined,
): AsyncGenerator<Snapshots[M]> {
  if (!isPageMethod(method) || !params) {
    throw new ShieldError("invalid_payload", 0, false, 0, session.language);
  }
  const seen = new Set<string>();
  let snapshot: { id: string; asOf: string; dataUntil: string } | undefined;
  for (let index = 0; index < 10_000; index++) {
    const page = await readReport(session, method, params);
    if (params.cursor) {
      seen.add(params.cursor);
    }
    /*
     * Keep the original boundaries outside the object yielded to the caller.
     * A reused ID with a new snapshot time or data cutoff would combine
     * different populations into one apparently consistent traversal.
     */
    snapshot ??= { id: page.snapshot_id, asOf: page.as_of, dataUntil: page.data_until };
    const next = page.next_cursor;
    if (
      snapshot.id !== page.snapshot_id ||
      snapshot.asOf !== page.as_of ||
      snapshot.dataUntil !== page.data_until ||
      (next && seen.has(next))
    ) {
      throw new ShieldError("invalid_response", 0, false, 0, session.language);
    }
    yield page;
    if (!next) {
      return;
    }
    params.cursor = next;
  }
  throw new ShieldError("invalid_response", 0, false, 0, session.language);
}
