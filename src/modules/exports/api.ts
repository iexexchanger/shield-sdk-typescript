import { captureInput } from "../../core/protocol/input.js";
import type { Pipeline } from "../../core/http/pipeline.js";
import type { ReportName, ReportQuery } from "../reports/query.js";
import type { ExportSnapshot, Snapshots } from "../reports/types.js";
import { downloadBytes } from "./receipt.js";
import { readReport, selectReport } from "../reports/reader.js";

/**
 * Manage asynchronous exports separately from read-only reports. Reuse the original
 * operation key for every retry of a creation or cancellation.
 */
export function exportJobs(session: Pipeline) {
  return Object.freeze({
    /**
     * Start one export of the selected dataset. The server processes the full query, so
     * pagination fields are invalid and retries must reuse the same operation key.
     */
    async create(
      report: ReportName,
      query: ReportQuery,
      format: "csv" | "jsonl",
      key: string,
    ): Promise<ExportSnapshot> {
      const request = captureInput(session.language, () => ({ ...query, report, format }));
      return readReport(session, "exports/create", request, key);
    },

    /**
     * Read the current state of an existing export. A status lookup cannot start a replacement
     * job when the original has expired.
     */
    status(exportId: string, key?: string): Promise<ExportSnapshot> {
      return readReport(session, "exports/status", { export_id: exportId }, key);
    },

    /**
     * Retrieve the verified bytes as stored by the server. A gzip payload remains compressed,
     * so decode it only after this call has validated the response.
     */
    download(exportId: string, key?: string): Promise<Buffer> {
      return selectReport(session, "exports/download", { export_id: exportId }, key, downloadBytes);
    },

    /**
     * Request cancellation of one exact job. Reuse the operation key when the first response
     * was lost to avoid creating an unrelated cancellation request.
     */
    cancel(exportId: string, key: string): Promise<Snapshots["exports/cancel"]> {
      return readReport(session, "exports/cancel", { export_id: exportId }, key);
    },
  });
}
