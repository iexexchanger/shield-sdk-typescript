import type { Config } from "./options.js";
import { ShieldError } from "../../error.js";

/**
 * Read only the named site's own settings. A supplied configuration map completely
 * replaces the process environment, including when a required setting is missing.
 * Do not enumerate unrelated secrets or propagate a provider's diagnostic text.
 */
export function fromEnvironment(settings: Readonly<Record<string, string | undefined>>): Config {
  try {
    /**
     * Look up only own properties. A tenant map may inherit defaults from
     * an application-wide prototype that belongs to another connection.
     */
    const read = (name: string) => (Object.hasOwn(settings, name) ? settings[name] : undefined);
    const apiKey = read("SHIELD_API_KEY");
    const baseUrl = read("SHIELD_URL");
    const revision = read("SHIELD_POLICY_VERSION");
    const mode = read("SHIELD_MODE");
    const environment = read("SHIELD_ENVIRONMENT");
    const domain = read("SHIELD_DOMAIN");
    const language = read("SHIELD_LANGUAGE");

    if (
      typeof apiKey !== "string" ||
      typeof baseUrl !== "string" ||
      typeof revision !== "string" ||
      !/^[1-9][0-9]{0,9}$/.test(revision) ||
      (mode !== "enforce" && mode !== "shadow") ||
      (environment !== undefined && environment !== "live" && environment !== "test") ||
      (language !== undefined && language !== "ru" && language !== "en")
    ) {
      throw new ShieldError("invalid_configuration");
    }
    return {
      apiKey,
      baseUrl,
      mode,
      policyVersion: Number(revision),
      ...(environment === undefined ? {} : { environment }),
      ...(domain === undefined ? {} : { domain }),
      ...(language === undefined ? {} : { language }),
    };
  } catch {
    throw new ShieldError("invalid_configuration");
  }
}
