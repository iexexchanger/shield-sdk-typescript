import type { Pipeline } from "../../core/http/pipeline.js";
import { type PageMethod, type PeriodQuery, type SummaryQuery, type ReportQuery } from "./query.js";
import type { Snapshots } from "./types.js";
import { iteratePages } from "./pages.js";
import { readReport } from "./reader.js";

import { quotaForecast } from "./forecast.js";

/**
 * Estimate future usage from application-owned counters without opening a connection.
 * The billing ledger returned by usage remains authoritative for consumed units.
 */
export function reportTools() {
  return Object.freeze({
    /**
     * Project expected volume across action profiles using caller-provided estimates.
     * Keep the result separate from actual paid and remaining plan balances.
     */
    forecast: quotaForecast,
  });
}

/**
 * Bind every named read to the reporting grant. Each method fixes its
 * endpoint and snapshot type before accepting an application selection.
 */
export function connectedReports(session: Pipeline) {
  return Object.freeze({
    ...reportTools(),
    /**
     * Discover the report capabilities advertised by the server. Check the catalog before
     * presenting grouping options that may be unavailable for this deployment.
     */
    catalog(key?: string): Promise<Snapshots["catalog"]> {
      return readReport(session, "catalog", {}, key);
    },

    /**
     * Read totals for one reporting interval. Inspect reconciliation status before treating
     * ratios as representative of the entire population.
     */
    summary(query: SummaryQuery, key?: string): Promise<Snapshots["summary"]> {
      return readReport(session, "summary", query, key);
    },

    /**
     * Retrieve a decision and its attempt history. The SDK verifies the
     * requested assessment ID. A timeline entry may describe another
     * step or operator feedback, so check its ID before attributing
     * the outcome to this particular decision.
     */
    assessment(assessmentId: string, key?: string): Promise<Snapshots["assessment"]> {
      return readReport(session, "assessment", { assessment_id: assessmentId }, key);
    },

    /**
     * Resolve the campaign identified by a previous report. Keep this identifier separate from
     * an individual assessment ID.
     */
    campaign(campaignId: string, key?: string): Promise<Snapshots["campaign"]> {
      return readReport(session, "campaign", { campaign_id: campaignId }, key);
    },

    /**
     * Read one ordered page of the change feed. Persist the new cursor only after the
     * corresponding object revisions have been stored locally.
     */
    changes(cursor?: string, pageSize = 50, key?: string): Promise<Snapshots["changes"]> {
      return readReport(
        session,
        "changes",
        { ...(cursor !== undefined ? { cursor } : {}), page_size: pageSize },
        key,
      );
    },

    /**
     * Read a chronological page for the selected window. Continue with its cursor or use the
     * pages iterator to enforce snapshot continuity.
     */
    timeseries(query: PeriodQuery, key?: string): Promise<Snapshots["timeseries"]> {
      return readReport(session, "timeseries", query, key);
    },

    /**
     * Group one page by a supported dimension. The selected interval and filters must remain
     * unchanged when following the cursor.
     */
    breakdown(query: PeriodQuery, key?: string): Promise<Snapshots["breakdown"]> {
      return readReport(session, "breakdown", query, key);
    },

    /**
     * Read one page of attempt summaries. Treat the returned cursor as opaque and use it only
     * with the same report selection.
     */
    attempts(query: PeriodQuery, key?: string): Promise<Snapshots["attempts"]> {
      return readReport(session, "attempts", query, key);
    },

    /**
     * List related campaigns in the selected interval. Use campaign to inspect one
     * server-issued identifier in detail.
     */
    campaigns(query: PeriodQuery, key?: string): Promise<Snapshots["campaigns"]> {
      return readReport(session, "campaigns", query, key);
    },

    /**
     * Compare registration attempts with observed account outcomes. Missing outcomes indicate
     * incomplete evidence rather than a successful registration.
     */
    registrations(query: PeriodQuery, key?: string): Promise<Snapshots["registrations"]> {
      return readReport(session, "registrations", query, key);
    },

    /**
     * Inspect mail attempts and observed delivery information. Use the coverage data to
     * distinguish missing notifications from confirmed outcomes.
     */
    mail(query: PeriodQuery, key?: string): Promise<Snapshots["mail"]> {
      return readReport(session, "mail", query, key);
    },

    /**
     * Inspect network observation coverage for the selected interval. Disagreements between
     * sources are diagnostic evidence rather than a final authorization decision.
     */
    network(query: PeriodQuery, key?: string): Promise<Snapshots["network"]> {
      return readReport(session, "network", query, key);
    },

    /**
     * Compare exchange attempts with created orders. Follow-up outcomes may arrive later than
     * the initial business request.
     */
    exchange(query: PeriodQuery, key?: string): Promise<Snapshots["exchange"]> {
      return readReport(session, "exchange", query, key);
    },

    /**
     * Inspect reconciliation coverage for the measured population. Check these counters before
     * interpreting rates in other reports.
     */
    coverage(query: PeriodQuery, key?: string): Promise<Snapshots["coverage"]> {
      return readReport(session, "coverage", query, key);
    },

    /**
     * Compare observed decisions with mature outcomes. Recent attempts without independent
     * evidence must not be counted as confirmed successes.
     */
    effectiveness(query: PeriodQuery, key?: string): Promise<Snapshots["effectiveness"]> {
      return readReport(session, "effectiveness", query, key);
    },

    /**
     * Read billed units and receipts for the selected period. Traffic filters are excluded
     * because usage follows the billing ledger.
     */
    usage(query: Omit<PeriodQuery, "filters">, key?: string): Promise<Snapshots["usage"]> {
      return readReport(session, "usage", query, key);
    },

    /**
     * Iterate one frozen query, validating snapshot continuity and cursor progress before
     * yield. A single traversal is bounded to 10,000 pages. Resume with the last cursor on
     * larger datasets.
     */
    pages<M extends PageMethod>(method: M, query: PeriodQuery): AsyncGenerator<Snapshots[M]> {
      /*
       * Async generators run their bodies only on the first next() call. Own the
       * selection immediately so two iterators can reuse the site's filter object
       * without one traversal silently reading the other traversal's population.
       */
      let params: ReportQuery | undefined;
      try {
        params = structuredClone(query);
      } catch {
        /*
         * Keep error delivery lazy as well. A selection that cannot be copied
         * fails on the first next() call before the transport runs.
         */
        params = undefined;
      }
      return iteratePages(session, method, params);
    },
  });
}
