import type { Config } from "./options.js";
import { ShieldError } from "../../error.js";
import { policyRevision } from "../validation/schema.js";
import { validDomain } from "../validation/values.js";

/**
 * Only the HTTP transport needs the bearer credential and the private destination.
 * Keep these values out of the resources, request bodies and generated operation list.
 */
export interface Credentials {
  readonly apiKey: string;
  readonly baseUrl: string;
  readonly environment: "test" | "live";
}

/**
 * Resources receive only the policy and localization settings needed to bind an
 * application command to the correct site and validate its eventual decision.
 */
export type ProjectContext = Readonly<
  Pick<Config, "domain" | "language"> & Required<Pick<Config, "policyVersion" | "mode">>
>;

/**
 * Each operation has one wall-clock budget covering all attempts and backoff.
 * The maximum number of retries is independent of the size of that budget.
 */
export interface RetryPolicy {
  readonly deadlineMs: number;
  readonly maxRetries: number;
}

/**
 * Split the trusted connection into narrowly scoped immutable values before building
 * resource handles. No component needs access to the caller's original options.
 */
export interface ConnectionSettings {
  readonly credentials: Credentials;
  readonly project: ProjectContext;
  readonly retry: RetryPolicy;
}

/**
 * Validate the original URL before a parser can normalize it into a different destination.
 * Only the exact HTTPS connection path and approved host representation are accepted.
 */
function validEndpoint(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const address = /^https:\/\/([a-zA-Z0-9.-]+)(?::[0-9]{1,5})?\/s\/[0-9a-f]{64}$/.exec(value);
  const host = address?.[1]?.toLowerCase();
  if (!host || !URL.canParse(value)) {
    return false;
  }

  /*
   * Some URL parsers expand abbreviated or octal IPv4 values. Require the validated hostname
   * to survive parsing unchanged and reject empty domain labels.
   */
  const parsed = new URL(value);
  const domain = host.replace(/\.$/, "");
  return (
    parsed.port !== "0" &&
    parsed.hostname === host &&
    domain.length <= 253 &&
    domain.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  );
}

/**
 * Snapshot only recognized options and read every property exactly once. In particular,
 * do not consult an application's URL or key getters again after authenticating the pair.
 * Normalize all configuration-provider exceptions before they cross the public boundary.
 */
export function resolveConnection(options: Config): ConnectionSettings {
  /**
   * A configuration provider may expose getters that throw diagnostic
   * messages containing secrets. Read each setting once and report only
   * the stable configuration error if the provider fails.
   */
  const read = <K extends keyof Config>(key: K): Config[K] | undefined => {
    try {
      return Object.hasOwn(options, key) ? options[key] : undefined;
    } catch {
      throw new ShieldError("invalid_configuration");
    }
  };
  const apiKey = read("apiKey");
  const baseUrl = read("baseUrl");
  const environment = read("environment");
  const configuredMode = read("mode");
  const revision = read("policyVersion");
  const mode = configuredMode === undefined ? "enforce" : configuredMode;
  const policyVersion = revision === undefined ? 1 : revision;
  const domain = read("domain");
  const language = read("language");
  const retries = read("maxRetries");
  const budget = read("deadlineMs");
  const maxRetries = retries === undefined ? 0 : retries;
  const deadlineMs = budget === undefined ? 3000 : budget;

  if (
    !validEndpoint(baseUrl) ||
    typeof apiKey !== "string" ||
    !/^[\x21-\x7e]{32,256}$/.test(apiKey) ||
    (environment !== undefined && environment !== "test" && environment !== "live") ||
    (domain !== undefined && !validDomain(domain)) ||
    (language !== undefined && language !== "en" && language !== "ru") ||
    (mode !== "shadow" && mode !== "enforce") ||
    !policyRevision(policyVersion) ||
    !Number.isInteger(maxRetries) ||
    maxRetries < 0 ||
    maxRetries > 2 ||
    !Number.isInteger(deadlineMs) ||
    deadlineMs < 100 ||
    deadlineMs > 10000
  ) {
    throw new ShieldError("invalid_configuration", 0, false, 0, language === "ru" ? "ru" : "en");
  }
  return {
    credentials: Object.freeze({ apiKey, baseUrl, environment: environment ?? "live" }),
    project: Object.freeze({
      mode,
      policyVersion,
      ...(domain === undefined ? {} : { domain }),
      ...(language === undefined ? {} : { language }),
    }),
    retry: Object.freeze({ maxRetries, deadlineMs }),
  };
}
