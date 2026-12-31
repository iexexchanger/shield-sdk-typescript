import { integrationAssessment } from "./documents.js";
import type { Assessment } from "../checks/input.js";
import type { RouteCode } from "../../core/protocol/routes.js";

/**
 * These profile names belong to the application. Bind each one to the operation actually
 * performed so changing a form label cannot change the assessment route.
 */
const profiles = {
  registration: ["auth.register", "registration"],
  exchange_order: ["exchange.create", "exchange_order"],
  password_reset: ["email.send", "password_reset"],
  resend: ["email.send", "resend"],
  email_verify: ["email.send", "email_verify"],
  support: ["email.send", "support"],
  promo_code: ["exchange.create", "exchange_quote"],
  partner_registration: ["auth.register", "invitation"],
} as const satisfies Record<string, readonly [Assessment["action"], RouteCode]>;

/**
 * A supported site workflow and its prerequisite checks. Choose the profile on the server
 * before accepting form input.
 */
export type ActionProfile = keyof typeof profiles;

/**
 * Identify absent field names without copying private values into
 * diagnostics. Exchange profiles require order references. Other profiles
 * expect a private mailbox. The preparation step separately checks values
 * and rejects conflicting routes or raw visitor data.
 */
export function missingProfileFields(profile: ActionProfile, input: Partial<Assessment>): string[] {
  if (!Object.hasOwn(profiles, profile)) {
    throw new TypeError("unknown_profile");
  }
  const [action] = profiles[profile];
  const missing: string[] = [];
  for (const name of ["action", "attempt_id", "flow_id", "channel", "occurred_at"] as const) {
    if (!input[name]) {
      missing.push(name);
    }
  }
  if (!input.actor?.type || (!input.actor.session_ref && !input.actor.user_ref)) {
    missing.push("actor");
  }
  if (action === "exchange.create") {
    if (!input.exchange?.direction_ref) {
      missing.push("exchange.direction_ref");
    }
    if (!input.exchange?.operation_ref) {
      missing.push("exchange.operation_ref");
    }
  } else {
    if (!input.email || !("domain" in input.email) || !input.email.domain) {
      missing.push("email.domain");
    }
    if (!input.email || !("address_ref" in input.email) || !input.email.address_ref) {
      missing.push("email.address_ref");
    }
  }
  return missing;
}

/**
 * Prepare an operation once, before queuing it for delivery. A retry must preserve the
 * original route and cannot weaken the profile's prerequisites.
 */
export function prepareProfile(profile: ActionProfile, input: Assessment) {
  const missing = missingProfileFields(profile, input);
  const [action, route] = profiles[profile];
  if (
    missing.length ||
    input.action !== action ||
    ("route_code" in input && input.route_code !== route) ||
    (input.email && "address" in input.email) ||
    (input.network && "ip" in input.network)
  ) {
    throw new TypeError("invalid_profile_context");
  }
  return integrationAssessment(input, route);
}
