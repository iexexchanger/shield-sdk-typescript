import { instant } from "../../core/validation/values.js";
import type { ReportQuery } from "./query.js";

/**
 * Evaluate the interval as a calendar window in the requested time zone. Raw elapsed
 * milliseconds differ from calendar days around daylight saving transitions.
 */
export function validWindow(query: ReportQuery, single: boolean): boolean {
  const zone = query.timezone ?? "UTC";
  if (
    typeof zone !== "string" ||
    zone.length > 72 ||
    zone === "Local" ||
    !["minute", "hour", "day"].includes(query.interval ?? "day")
  ) {
    return false;
  }
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    timeZoneName: "longOffset",
  });
  if (single && query.from === undefined && query.to === undefined) {
    return true;
  }
  const from = instant(query.from),
    to = instant(query.to);
  if (!(from < to)) {
    return false;
  }
  const days = query.interval === "minute" ? 1 : query.interval === "hour" ? 31 : 90;
  const offset = (timestamp: number) => {
    const label = formatter
      .formatToParts(timestamp)
      .find((part) => part.type === "timeZoneName")?.value;
    const pieces = /^GMT([+-])(\d\d):(\d\d)$/.exec(label ?? "");
    return pieces
      ? (pieces[1] === "+" ? 1 : -1) * (Number(pieces[2]) * 60 + Number(pieces[3])) * 60000
      : 0;
  };
  /*
   * Offset changes need not be whole hours. Compare local calendar boundaries instead of
   * assuming a fixed length for the first or last day.
   */
  return to + offset(to) - (from + offset(from)) <= days * 86400000;
}
