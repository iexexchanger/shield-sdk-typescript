import type { Language, Mode } from "../protocol/context.js";

/**
 * Connection inputs for a trusted server. Shield.connect reads recognized
 * properties once and retains its own settings. Changing this object after
 * connection cannot rotate the active credential. Construct a fresh site
 * when the key or policy changes.
 */
export interface Config {
  /**
   * Credential issued for this connection. Retrieve it from server-side secret storage and
   * keep it separate from reference derivation secrets.
   */
  apiKey: string;

  /**
   * Exact HTTPS connection URL including its private path. Do not append a trailing slash or
   * an API version because the transport constructs the resource path.
   */
  baseUrl: string;

  /**
   * Site domain for a domain-bound credential. Leave this unset for an unrestricted
   * connection, independently of the mailbox domain being checked.
   */
  domain?: string;

  /**
   * Environment assigned to the connection. Omitting it selects live, whereas passing an
   * unrecognized value is an integration error.
   */
  environment?: "test" | "live";

  /**
   * Expected positive policy revision, defaulting to 1. A decision made
   * under another revision fails validation and cannot be applied to
   * the submitted attempt.
   */
  policyVersion?: number;

  /**
   * Expected decision mode, defaulting to enforce. A shadow connection
   * records recommendations while the site's own rules continue to
   * govern admission.
   */
  mode?: Mode;

  /**
   * Number of additional attempts sharing the same deadline. The default disables retries
   * and the upper bound is two.
   */
  maxRetries?: number;

  /**
   * Budget in milliseconds for transport, backoff and response handling.
   * All attempts share this budget. The default is 3,000 milliseconds
   * and the accepted range is 100 through 10,000.
   */
  deadlineMs?: number;

  /**
   * Default language for localized response text. English is used when omitted and
   * individual calls can change it without mutating the connection.
   */
  language?: Language;
}
