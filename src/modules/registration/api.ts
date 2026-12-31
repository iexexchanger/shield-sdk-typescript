import { RegistrationSession } from "./session.js";
import { RegistrationAdapter } from "./adapter.js";
import { PrivilegePolicy } from "./privilege-policy.js";
import { googleReference } from "./verified-identity.js";

/**
 * Issue form sessions and capture registration evidence from trusted server state.
 * These factories never store application secrets in the shared client.
 */
export function registrationTools() {
  return Object.freeze({
    /**
     * Create a proof issuer for one project, form and entry point. Issue
     * a separate proof for each form visit and retain the same server-side
     * settings until every outstanding proof has expired.
     */
    session(...settings: ConstructorParameters<typeof RegistrationSession>): RegistrationSession {
      return new RegistrationSession(...settings);
    },

    /**
     * Combine the project's proof issuer with the proxy list and optional
     * local directory. The adapter uses private network references by
     * default. A raw-IP configuration cannot also use a local directory.
     */
    adapter(...settings: ConstructorParameters<typeof RegistrationAdapter>): RegistrationAdapter {
      return new RegistrationAdapter(...settings);
    },

    /**
     * Choose who reviews the first benefit and how long the application
     * may wait for a decision. Reuse this policy on retries so a repeated
     * request cannot extend the deadline or remove manual review.
     */
    privilegePolicy(...settings: ConstructorParameters<typeof PrivilegePolicy>): PrivilegePolicy {
      return new PrivilegePolicy(...settings);
    },

    /**
     * Bind a verified Google subject to the current project. Both accepted
     * Google issuer spellings produce the same reference. Authenticate
     * the identity token on the server before calling this helper.
     */
    googleReference,
  });
}
