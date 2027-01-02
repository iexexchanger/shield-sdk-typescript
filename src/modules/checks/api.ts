import { isIP } from "node:net";
import type { Pipeline } from "../../core/http/pipeline.js";
import { acceptsDocument, captureInput, encodeDocument } from "../../core/protocol/input.js";
import type { Language } from "../../core/protocol/context.js";
import {
  matches,
  flag,
  choice,
  fingerprint,
  integer,
  timestamp,
} from "../../core/validation/schema.js";
import { record, validDomain, validText, type JsonObject } from "../../core/validation/values.js";
import { ShieldError } from "../../error.js";
import { checkFields, reportFields, signals } from "./signals.js";

type Source = "system" | "project" | "rule" | "admin" | "request";
export type RiskBand = "R0" | "R1" | "R2" | "R3" | "R4" | "R5" | "R6";
export type Thresholds = readonly [number, number?, number?, number?, number?, number?];
const levelTypes = ["low", "medium", "high", "critical"] as const;
export type RiskLevelType = (typeof levelTypes)[number];
export interface RiskLevel<T extends RiskLevelType = RiskLevelType> {
  readonly name: T;
  readonly min: number;
}
export type RiskSettings = {
  readonly thresholds?: Thresholds;
  readonly levels?: readonly [
    RiskLevel<"low">,
    RiskLevel<"medium">,
    RiskLevel<"high">,
    RiskLevel<"critical">?,
  ];
  readonly band_names?: readonly string[];
  readonly weights?: Partial<Record<(typeof signals)[number], number>> & {
    readonly trusted_network_history?: 0;
  };
};
export type Email =
  | { address: string }
  | {
      domain: string;
      address_ref?: string;
      generated_name_signal?: "low" | "high" | "unknown";
    };
export type Network = ({ ip: string } | { ip_ref: string }) & {
  readonly session_ref?: string;
};
const networkKinds = [
  "residential",
  "mobile",
  "corporate",
  "commercial_vpn",
  "free_vpn",
  "corporate_vpn",
  "public_proxy",
  "residential_proxy",
  "tor",
  "hosting",
  "datacenter",
  "cloud",
  "privacy_relay",
  "unknown",
] as const;
export interface NetworkResult {
  readonly status: "available" | "unknown" | "unavailable" | "partial" | "stale";
  readonly connection_type: (typeof networkKinds)[number];
  readonly version?: string;
  readonly provider?: {
    readonly id: string;
    readonly name: string;
    readonly confidence: "low" | "medium" | "high";
  };
  readonly asn?: {
    readonly number: number;
    readonly country: string;
    readonly organization: string;
  };
  readonly vpn: boolean | null;
  readonly tor: boolean | null;
  readonly proxy: boolean | null;
  readonly hosting: boolean | null;
  readonly residential_proxy: boolean | null;
  readonly reputation: {
    readonly status: "unknown" | "good" | "mixed" | "bad";
    readonly abuse_score: number | null;
    readonly scopes?: Readonly<
      Partial<Record<"ip" | "subnet" | "asn" | "vpn" | "project", number>>
    >;
  };
}
export interface Enforcement {
  readonly block_required: boolean;
  readonly reasons: readonly string[];
}
export interface Context {
  readonly subject_ref?: string;
  readonly label?: string;
  readonly marks?: readonly string[];
  readonly risk_settings?: RiskSettings;
  readonly behavior?: {
    automated?: boolean;
    form_duration_ms?: number;
    session_age_seconds?: number;
    previous_attempts?: number;
  };
}
export type Metadata = Pick<Context, "subject_ref" | "label" | "marks" | "risk_settings">;
export interface Input extends Context {
  readonly email?: Email;
  readonly network?: Network;
}
export interface ScreenInput extends Context {
  readonly email?: string | Email;
  readonly ip?: string | Network;
}
export interface Check {
  readonly id: string;
  readonly status: "passed" | "matched" | "unavailable" | "missing" | "not_applicable";
  readonly weight: number;
  readonly signal_level?: RiskLevelType;
  readonly weight_source: Source;
  readonly threshold: number;
  readonly value?: number;
  readonly points: number;
  readonly source: string;
  readonly reason: string;
  readonly message: string;
  readonly window_seconds?: number;
  readonly source_version?: string;
  readonly source_updated_at?: string;
  readonly suggested_domain?: string;
}
export interface Report {
  readonly enforcement?: Enforcement;
  readonly network?: NetworkResult;
  readonly assessment_id: string;
  readonly evaluated_at: string;
  readonly label_name?: string;
  readonly domain_policy?: {
    readonly source: "project" | "rule";
    readonly match: "allow" | "deny" | "none";
    readonly domain_allowed: boolean;
    readonly level_allowed: boolean | null;
  };
  readonly rule_name?: string;
  readonly label?: string;
  readonly marks?: readonly string[];
  readonly language: Language;
  readonly assessment_status: "complete" | "partial" | "not_assessed";
  readonly risk_score: number | null;
  readonly risk_band: RiskBand | null;
  readonly risk_percent: number | null;
  readonly risk_level: RiskLevelType | null;
  readonly risk_band_name: string | null;
  readonly levels: readonly RiskLevel[];
  readonly levels_source: Source;
  readonly band_names: readonly string[];
  readonly confidence: "low" | "medium" | "high";
  readonly scale_version: "bands-1" | "custom-1";
  readonly rules_version: string;
  readonly thresholds: Thresholds;
  readonly thresholds_source: Source;
  readonly risk: Readonly<Record<"email" | "network" | "history" | "behavior", number>> | null;
  readonly categories: readonly string[];
  readonly reasons: readonly string[];
  readonly checks: readonly Check[];
}

const tag = (v: unknown) => typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(v);
const points = integer(0, 100);
const source = choice("system", "project", "rule", "admin", "request");
const texts = (items: unknown): items is string[] =>
  Array.isArray(items) && items.every(validText) && new Set(items).size === items.length;
const starts = (items: unknown): items is Thresholds =>
  Array.isArray(items) &&
  items.length >= 1 &&
  items.length <= 6 &&
  items.every((n, i) => integer(1, 100)(n) && n > (items[i - 1] ?? 0));

const isName = (v: unknown): boolean =>
  typeof v === "string" && /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,31}$/u.test(v) && v.trim() === v;
const names = (value: unknown): value is string[] =>
  texts(value) &&
  value.length >= 2 &&
  value.length <= 7 &&
  value.every(isName) &&
  new Set(value.map((v) => v.toLowerCase())).size === value.length;

/** Lower bounds are inclusive for both a matched signal and the final score. */
function levelName(scale: readonly RiskLevel[], score: number): RiskLevelType | undefined {
  for (let index = scale.length - 1; index >= 0; index--) {
    const level = scale[index];
    if (level && score >= level.min) return level.name;
  }
  return undefined;
}

function levels(value: unknown): value is RiskLevel[] {
  if (!Array.isArray(value) || value.length < 3 || value.length > 4) return false;
  let previous = -1;
  for (const [index, level] of value.entries()) {
    if (
      !matches(level, { name: validText, min: points }) ||
      level.name !== levelTypes[index] ||
      !points(level.min) ||
      level.min <= previous ||
      (previous === -1 && level.min !== 0)
    )
      return false;
    previous = level.min;
  }
  return true;
}

/** Interpret a measured score on the exact scale returned by the server. */
export function riskBand(
  score: number,
  thresholds: Thresholds = [10, 30, 45, 60, 70, 85],
): RiskBand {
  if (!points(score) || !starts(thresholds)) throw new RangeError("invalid_risk_scale");
  return ("R" + thresholds.filter((n) => n !== undefined && n <= score).length) as RiskBand;
}

/** Check application input without a connection. The client sets the project domain. */
export function isAssessmentInput(value: unknown): value is Input {
  try {
    return (
      record(value) &&
      !("domain" in value) &&
      validInput(value) &&
      acceptsDocument(value, (fields) => !("domain" in fields) && validInput(fields))
    );
  } catch {
    return false;
  }
}

/** Reject ambiguous inputs before dispatch. The server owns canonical address validation. */
function validInput(fields: JsonObject): boolean {
  return (
    matches(fields, {
      domain: validDomain,
      label: tag,
      subject_ref: fingerprint,
      marks: (v) => texts(v) && v.length >= 1 && v.length <= 12 && v.every(tag),
      risk_settings: (v) =>
        matches(v, {
          thresholds: starts,
          levels,
          band_names: names,
          weights: (w) =>
            record(w) &&
            Object.keys(w).length > 0 &&
            Object.entries(w).every(
              ([key, weight]) =>
                signals.some((name) => name === key) &&
                points(weight) &&
                (key !== "trusted_network_history" || weight === 0),
            ),
        }) &&
        Object.keys(v).length > 0 &&
        (v.band_names === undefined ||
          (Array.isArray(v.band_names) &&
            starts(v.thresholds) &&
            v.band_names.length === v.thresholds.length + 1)),
      email: (v) =>
        (matches(v, { address: validText }) &&
          typeof v.address === "string" &&
          /^[^@\s]+@[^@\s]+$/u.test(v.address)) ||
        (matches(v, {
          domain: validDomain,
          address_ref: fingerprint,
          generated_name_signal: choice("high", "low", "unknown"),
        }) &&
          v.domain !== undefined),
      network: (v) =>
        (matches(v, {
          session_ref: fingerprint,
          ip: (value) => typeof value === "string" && !value.includes("%") && isIP(value) > 0,
        }) &&
          v.ip !== undefined) ||
        (matches(v, { ip_ref: fingerprint, session_ref: fingerprint }) && v.ip_ref !== undefined),
      behavior: (v) =>
        matches(v, {
          automated: flag,
          form_duration_ms: integer(0, 86400000),
          session_age_seconds: integer(0, 31536000),
          previous_attempts: integer(0, 1000000),
        }) && Object.keys(v).length > 0,
    }) &&
    (fields.email !== undefined || fields.network !== undefined || fields.behavior !== undefined)
  );
}

/** Unknown data is distinct from a negative match. Never expose raw session or address fields. */
function validNetwork(value: unknown): boolean {
  const nullableFlag = (v: unknown) => v === null || flag(v);
  return (
    matches(value, {
      status: choice("available", "partial", "stale", "unknown", "unavailable"),
      connection_type: choice(...networkKinds),
      version: validText,
      provider: (p) =>
        matches(p, {
          id: validText,
          name: validText,
          confidence: choice("low", "medium", "high"),
        }) && Object.keys(p).length === 3,
      asn: (a) =>
        matches(a, {
          number: integer(1, 4294967295),
          country: (v) => typeof v === "string" && /^(?:[A-Z]{2})?$/.test(v),
          organization: (v) => typeof v === "string" && v.length <= 512,
        }) && Object.keys(a).length === 3,
      vpn: nullableFlag,
      tor: nullableFlag,
      proxy: nullableFlag,
      hosting: nullableFlag,
      residential_proxy: nullableFlag,
      reputation: (r) =>
        matches(r, {
          status: choice("unknown", "good", "mixed", "bad"),
          abuse_score: (v) => v === null || points(v),
          scopes: (v) =>
            matches(v, {
              ip: points,
              subnet: points,
              asn: points,
              vpn: points,
              project: points,
            }),
        }) &&
        r.status !== undefined &&
        r.abuse_score !== undefined &&
        (r.status === "unknown") === (r.abuse_score === null),
    }) &&
    [
      "status",
      "connection_type",
      "vpn",
      "tor",
      "proxy",
      "hosting",
      "residential_proxy",
      "reputation",
    ].every((key) => Object.hasOwn(value, key))
  );
}

/** A project restriction is independent of the numerical score and must be internally consistent. */
function validEnforcement(value: unknown, policy: unknown, matched: readonly string[]): boolean {
  if (
    !record(value) ||
    Object.keys(value).length !== 2 ||
    !texts(value.reasons) ||
    value.block_required !== value.reasons.length > 0
  )
    return false;
  const reasons = value.reasons;
  const domain =
    record(policy) && policy.domain_allowed === false
      ? policy.match === "deny"
        ? "DOMAIN_DENIED"
        : "DOMAIN_NOT_ALLOWED"
      : undefined;
  const level = record(policy) && policy.level_allowed === false;
  return (
    (!domain || reasons.includes(domain)) &&
    level === reasons.includes("RISK_LEVEL_NOT_ALLOWED") &&
    reasons.every(
      (key) =>
        key === domain ||
        [
          "WINDOW_LIMIT_REACHED",
          "WINDOW_CLOSED",
          "WINDOW_SUBJECT_REQUIRED",
          "RISK_LEVEL_NOT_ALLOWED",
        ].includes(key) ||
        matched.includes(key),
    )
  );
}

/** Check correlation, weights, scale and breakdown before releasing the immutable receipt. */
function validReport(body: JsonObject, sent: JsonObject): boolean {
  const input = sent as Input;
  const settings = input.risk_settings;
  const policy = body.domain_policy;
  if (
    "domain_policy" in body &&
    (!input.email ||
      !record(policy) ||
      Object.keys(policy).length !== 4 ||
      !choice("project", "rule")(policy.source) ||
      (policy.source === "rule" && !body.rule_name) ||
      !choice("allow", "deny", "none")(policy.match) ||
      typeof policy.domain_allowed !== "boolean" ||
      (policy.match !== "none" && policy.domain_allowed !== (policy.match === "allow")) ||
      (policy.level_allowed !== null &&
        (typeof policy.level_allowed !== "boolean" || body.risk_level === null)))
  )
    return false;
  if (
    ("network" in body && (!input.network || !validNetwork(body.network))) ||
    Object.keys(body).some((field) => !reportFields.has(field)) ||
    typeof body.assessment_id !== "string" ||
    !/^as_[0-9a-f]{32}$/.test(body.assessment_id) ||
    !timestamp(body.evaluated_at) ||
    body.label !== input.label ||
    (("label_name" in body || "rule_name" in body) &&
      (!input.label || !isName(body.label_name) || !isName(body.rule_name))) ||
    JSON.stringify(body.marks) !== JSON.stringify(input.marks) ||
    !starts(body.thresholds) ||
    !source(body.thresholds_source) ||
    !levels(body.levels) ||
    !source(body.levels_source) ||
    (body.levels_source === "request") !== (settings?.levels !== undefined) ||
    (settings?.levels &&
      (settings.levels.length !== body.levels.length ||
        body.levels.some(
          (level, i) =>
            level.min !== settings.levels?.[i]?.min || level.name !== settings.levels?.[i]?.name,
        ))) ||
    !names(body.band_names) ||
    body.band_names.length !== body.thresholds.length + 1 ||
    (settings?.thresholds &&
      body.band_names.some((name, i) => name !== (settings.band_names?.[i] ?? "R" + i))) ||
    body.risk_percent !== body.risk_score ||
    (body.thresholds_source === "request") !== (settings?.thresholds !== undefined) ||
    (settings?.thresholds &&
      JSON.stringify(settings.thresholds) !== JSON.stringify(body.thresholds)) ||
    body.scale_version !== (body.thresholds_source === "system" ? "bands-1" : "custom-1") ||
    !validText(body.rules_version) ||
    !texts(body.categories) ||
    !texts(body.reasons) ||
    !choice("low", "medium", "high")(body.confidence) ||
    !Array.isArray(body.checks) ||
    body.checks.length === 0
  )
    return false;
  let measured = false;
  let incomplete = false;
  let total = 0;
  const ids = new Set<string>();
  const reasons: string[] = [];
  for (const item of body.checks) {
    if (
      !record(item) ||
      !validText(item.id) ||
      ids.has(item.id) ||
      Object.keys(item).some((field) => !checkFields.has(field)) ||
      !choice("passed", "matched", "unavailable", "missing", "not_applicable")(item.status) ||
      !validText(item.source) ||
      !validText(item.message) ||
      !validText(item.reason) ||
      !points(item.points) ||
      !points(item.weight) ||
      (item.signal_level !== undefined &&
        (item.status !== "matched" || item.signal_level !== levelName(body.levels, item.weight))) ||
      !source(item.weight_source) ||
      !integer(1, 1000000)(item.threshold) ||
      (item.window_seconds !== undefined && !integer(1, 86400)(item.window_seconds)) ||
      (item.source_updated_at !== undefined && !timestamp(item.source_updated_at)) ||
      (item.source_version !== undefined && !validText(item.source_version)) ||
      (item.suggested_domain !== undefined && !validText(item.suggested_domain)) ||
      (item.value !== undefined && !integer(0)(item.value)) ||
      (item.points !== 0 && item.points !== item.weight) ||
      (item.status !== "matched" && item.points !== 0)
    )
      return false;
    const observed = item.status === "matched" || item.status === "passed";
    if (observed !== (item.value !== undefined)) return false;
    measured ||= observed && (item.source !== "history" || item.value !== 0);
    incomplete ||= item.status === "missing" || item.status === "unavailable";
    total += item.points;
    ids.add(item.id);
    if (item.status === "matched") reasons.push(item.id);
    const override: unknown = record(settings?.weights)
      ? (settings.weights as JsonObject)[item.id.toLowerCase()]
      : undefined;
    if (
      (override !== undefined) !== (item.weight_source === "request") ||
      (override !== undefined && override !== item.weight)
    )
      return false;
  }
  if (JSON.stringify(body.reasons) !== JSON.stringify(reasons)) return false;
  if ("enforcement" in body && !validEnforcement(body.enforcement, policy, reasons)) return false;
  if (!measured)
    return (
      body.assessment_status === "not_assessed" &&
      body.risk_score === null &&
      body.risk_level === null &&
      body.risk_band_name === null &&
      body.risk_band === null &&
      body.risk === null
    );
  const score = body.risk_score;
  if (!points(score)) return false;
  const expected = riskBand(score, body.thresholds);
  const parts = body.risk;
  return (
    body.assessment_status === (incomplete ? "partial" : "complete") &&
    points(body.risk_score) &&
    body.risk_band === expected &&
    body.risk_band_name === body.band_names[Number(expected.slice(1))] &&
    body.risk_level === levelName(body.levels, score) &&
    record(parts) &&
    Object.keys(parts).length === 4 &&
    points(parts.email) &&
    points(parts.history) &&
    points(parts.network) &&
    points(parts.behavior) &&
    total === parts.email + parts.history + parts.network + parts.behavior &&
    body.risk_score === Math.min(100, total)
  );
}

/** Prepare a single measurement without synthesizing an action, session or workflow. */
export function connectedChecks(session: Pipeline) {
  function metadata(value: Metadata): Metadata {
    if (
      !record(value) ||
      Object.keys(value).some(
        (key) => !["label", "marks", "risk_settings", "subject_ref"].includes(key),
      )
    ) {
      throw new Error("invalid_payload");
    }
    return value;
  }

  function submit(
    path: "assess" | "email/check" | "ip/check",
    input: () => Input,
    key?: string,
    language?: Language,
  ) {
    return session.execute<Report>({
      path,
      key,
      language,
      payload: () => {
        const fields = input();
        if ("domain" in fields || "toJSON" in fields) throw new Error("reserved_field");
        return { ...fields, domain: session.project.domain };
      },
      validate: validInput,
      decode: (body, sent, locale) => {
        if (!validReport(body, sent))
          throw new ShieldError("invalid_response", 0, false, 0, locale);
        return body as unknown as Report;
      },
    });
  }
  /** Validate every row before dispatch. The domain is set by the connection. */
  function packet(items: readonly Input[], key: string, language?: Language) {
    return {
      key,
      language,
      payload: () => {
        if (!Array.isArray(items) || items.length < 1 || items.length > 32)
          throw new Error("invalid_payload");
        const rows = [];
        for (let index = 0; index < items.length; index++) {
          const item: unknown = items[index];
          if (!record(item) || "domain" in item || "toJSON" in item)
            throw new Error("invalid_payload");
          rows.push({ ...item, domain: session.project.domain });
        }
        return { items: rows };
      },
      validate: (fields: JsonObject) =>
        typeof key === "string" &&
        key.length > 0 &&
        Array.isArray(fields.items) &&
        fields.items.length > 0 &&
        fields.items.length <= 32 &&
        fields.items.every((row) => record(row) && validInput(row)),
    };
  }

  /** Read only the current batch and snapshot each row before advancing the source. */
  async function* batches(
    source: Iterable<Input> | AsyncIterable<Input>,
    importId: string,
    size = 8,
  ): AsyncGenerator<{ key: string; items: readonly Input[] }, void> {
    if (
      !integer(1, 32)(size) ||
      typeof importId !== "string" ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,51}$/.test(importId)
    ) {
      throw new ShieldError("invalid_payload", 0, false, 0, session.language);
    }
    const prefix = "stream_" + importId + "_";
    let index = 0;
    let items: Input[] = [];
    for await (const row of source) {
      items.push(
        captureInput(session.language, () => {
          if (!record(row) || "domain" in row || "toJSON" in row) throw new Error("reserved_field");
          return encodeDocument(row, validInput).fields;
        }),
      );
      if (items.length === size) {
        yield { key: prefix + index++, items };
        items = [];
      }
    }
    if (items.length) yield { key: prefix + index, items };
  }

  return Object.freeze({
    batches,
    batch: (items: readonly Input[], key: string, language?: Language) =>
      session.execute<Report[]>({
        ...packet(items, key, language),
        path: "assess/batch",
        decode: (body, sent, locale) => {
          const reports = body.reports;
          const rows = sent.items;
          if (
            !Array.isArray(rows) ||
            !Array.isArray(reports) ||
            reports.length !== rows.length ||
            Object.keys(body).length !== 2 ||
            !reports.every(
              (report, i) =>
                record(report) &&
                record(rows[i]) &&
                report.language === locale &&
                validReport(report, rows[i]),
            ) ||
            new Set(reports.map((report) => report.assessment_id)).size !== rows.length
          )
            throw new ShieldError("invalid_response", 0, false, 0, locale);
          return reports as Report[];
        },
      }),
    submitBatch: (items: readonly Input[], key: string, language?: Language) =>
      session.execute<{ job_id: string; count: number }>({
        ...packet(items, key, language),
        path: "assess/async",
        decode: (body, sent, locale) => {
          if (
            !Array.isArray(sent.items) ||
            body.count !== sent.items.length ||
            typeof body.job_id !== "string" ||
            !/^job_[0-9a-f]{32}$/.test(body.job_id) ||
            Object.keys(body).length !== 3
          )
            throw new ShieldError("invalid_response", 0, false, 0, locale);
          return { job_id: body.job_id, count: sent.items.length };
        },
      }),
    assess: (input: Input, key?: string, language?: Language) =>
      submit("assess", () => input, key, language),
    screen: (input: ScreenInput, key?: string, language?: Language) =>
      submit(
        "assess",
        () => {
          const { email, ip, ...rest } = input;
          if ("network" in rest) throw new Error("invalid_payload");
          return {
            ...rest,
            ...(email === undefined
              ? {}
              : {
                  email: typeof email === "string" ? { address: email } : email,
                }),
            ...(ip === undefined ? {} : { network: typeof ip === "string" ? { ip } : ip }),
          };
        },
        key,
        language,
      ),
    email: (email: Email, key?: string, context: Metadata = {}) =>
      submit("email/check", () => ({ ...metadata(context), email }), key),
    ip: (ip: string | Network, key?: string, context: Metadata = {}) =>
      submit(
        "ip/check",
        () => ({
          ...metadata(context),
          network: typeof ip === "string" ? { ip } : ip,
        }),
        key,
      ),
  });
}
