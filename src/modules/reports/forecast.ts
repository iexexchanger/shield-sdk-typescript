/**
 * Forecast usage from purchased quota, the owner's budget and actual monthly consumption.
 * Use this estimate for capacity planning rather than billing decisions.
 */
export function quotaForecast(
  limit: number,
  approved: number,
  used: number,
  elapsed: number,
  period: number,
  recent = 0,
  previous = 0,
) {
  for (const value of [limit, approved, used, recent, previous]) {
    if (!Number.isInteger(value) || value < 0 || value > 2147483647) {
      throw new TypeError("invalid_usage");
    }
  }
  if (
    !Number.isInteger(elapsed) ||
    !Number.isInteger(period) ||
    elapsed < 0 ||
    period < 1 ||
    elapsed > period ||
    period > 32 * 86400
  ) {
    throw new TypeError("invalid_usage_window");
  }
  const ceiling = Math.min(limit, approved);
  const remaining = Math.max(0, ceiling - used);
  const seconds = used && elapsed ? Math.floor((remaining * elapsed) / used) : null;
  let status: "normal" | "exhausted" | "forecast" | "low" = "normal";
  if (!remaining) {
    status = "exhausted";
  } else if (seconds !== null && seconds < period - elapsed) {
    status = "forecast";
  } else if (remaining * 10 <= ceiling) {
    status = "low";
  }
  return {
    status,
    remaining,
    seconds_left: remaining ? seconds : 0,
    anomaly: previous > 0 && recent >= 20 && recent >= 3 * previous,
  };
}
