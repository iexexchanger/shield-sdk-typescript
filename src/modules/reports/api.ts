import type { Pipeline } from "../../core/http/pipeline.js";
import { integer, matches, timestamp } from "../../core/validation/schema.js";
import { instant, record, validText, type JsonObject } from "../../core/validation/values.js";
import type { Language } from "../../core/protocol/context.js";
import { ShieldError } from "../../error.js";

/** A UTC interval with an inclusive start and an exclusive end. */
export interface UsageQuery {
  readonly from: string;
  readonly to: string;
}

/** Calendar usage at snapshot time. A zero quota leaves the period uncapped. */
export interface UsagePeriod {
  readonly quota: number;
  readonly used: number;
  readonly available: number | null;
  readonly resets_at: string;
}

/** A separate connection can see usage without seeing the project's remaining quota. */
export interface UsageSnapshot {
  readonly schema_version: "reports-1";
  readonly snapshot_id: string;
  readonly language: Language;
  readonly accuracy: "exact";
  readonly as_of: string;
  readonly data_until: string;
  readonly units: number;
  readonly receipts: number;
  readonly reported_retries: number | null;
  readonly balance: {
    readonly shared: boolean;
    readonly available: number | null;
    readonly quota?: number;
    readonly per_minute?: number;
    readonly daily?: UsagePeriod;
    readonly weekly?: UsagePeriod;
    readonly license_package?: boolean;
    readonly access_until?: string;
  };
}

const counter = integer();
const maxPeriod = 90n * 86400n * 1000000000n;

/** Date.parse preserves milliseconds. Keep the remaining RFC 3339 digits for boundary checks. */
function nanos(text: string): bigint {
  const fraction = /\.(\d+)/u.exec(text)?.[1] ?? "";
  return BigInt(instant(text)) * 1000000n + BigInt(fraction.padEnd(9, "0").slice(3));
}

function validPeriod(query: JsonObject): boolean {
  if (
    !matches(query, { from: timestamp, to: timestamp }) ||
    typeof query.from !== "string" ||
    typeof query.to !== "string"
  )
    return false;
  const duration = nanos(query.to) - nanos(query.from);
  return duration > 0n && duration <= maxPeriod;
}

const quota = integer(0, 1_000_000_000);
const dayMs = 86_400_000;

/** Validate the counter and its UTC reset against the original snapshot, including retries. */
function validWindow(value: unknown, reset: number): value is UsagePeriod {
  return (
    record(value) &&
    quota(value.quota) &&
    counter(value.used) &&
    value.available === (value.quota === 0 ? null : Math.max(0, value.quota - value.used)) &&
    timestamp(value.resets_at) &&
    nanos(value.resets_at) === BigInt(reset) * 1_000_000n
  );
}

/** Old snapshots and scoped connections omit both project counters. */
function validWindows(balance: JsonObject, captured: string): boolean {
  const { daily, weekly } = balance;
  if (daily === undefined && weekly === undefined) return true;
  const day = Math.floor(instant(captured) / dayMs) * dayMs;
  const daysUntilMonday = 7 - ((new Date(day).getUTCDay() + 6) % 7);
  return (
    counter(balance.available) &&
    validWindow(daily, day + dayMs) &&
    validWindow(weekly, day + daysUntilMonday * dayMs) &&
    weekly.used >= daily.used
  );
}

/** Validate both the requested end and the database snapshot time before exposing counters. */
function validSnapshot(body: JsonObject, end: string): boolean {
  const balance = body.balance;
  if (!timestamp(body.as_of) || !timestamp(body.data_until)) return false;
  const captured = nanos(body.as_of);
  const until = nanos(end);
  return (
    body.schema_version === "reports-1" &&
    validText(body.snapshot_id) &&
    body.snapshot_id.length <= 80 &&
    body.accuracy === "exact" &&
    nanos(body.data_until) === (captured < until ? captured : until) &&
    counter(body.units) &&
    counter(body.receipts) &&
    (body.reported_retries === null || counter(body.reported_retries)) &&
    record(balance) &&
    typeof balance.shared === "boolean" &&
    validWindows(balance, body.as_of) &&
    (balance.available === null || counter(balance.available)) &&
    (balance.quota === undefined || counter(balance.quota)) &&
    (balance.per_minute === undefined || counter(balance.per_minute)) &&
    (balance.license_package === undefined || typeof balance.license_package === "boolean") &&
    (balance.access_until === undefined || timestamp(balance.access_until))
  );
}

/** Use the captured request bytes for correlation even if the caller mutates its query. */
export function connectedReports(session: Pipeline) {
  return Object.freeze({
    usage: (query: UsageQuery, key?: string) =>
      session.execute<UsageSnapshot>({
        path: "reports/usage",
        key,
        payload: () => ({ ...query }),
        validate: validPeriod,
        decode: (body, sent, locale) => {
          if (typeof sent.to !== "string" || !validSnapshot(body, sent.to))
            throw new ShieldError("invalid_response", 0, false, 0, locale);
          return body as unknown as UsageSnapshot;
        },
      }),
  });
}
