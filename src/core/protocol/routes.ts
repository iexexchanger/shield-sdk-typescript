import { knownKey } from "../validation/values.js";
import type { Action } from "./context.js";

/**
 * Each application route maps to the operation that can produce its evidence. Keep this
 * relationship consistent when adding another entry point for the same action.
 */
const routes = {
  "auth.register": ["registration", "invitation"],
  "exchange.create": ["exchange_order", "exchange_quote"],
  "email.send": [
    "email_verify",
    "email_change",
    "password_reset",
    "resend",
    "support",
    "payment_notice",
    "security_notice",
  ],
} as const satisfies Record<Action, readonly string[]>;

/**
 * Identifier for the site operation that produced the evidence. The selected route must
 * agree with the assessment action and channel.
 */
export type RouteCode = (typeof routes)[Action][number];

/**
 * Validate the route when an integration declares one. Missing context may be permitted
 * for a standalone check, but conflicting fields cannot describe a valid integrated
 * request.
 */
export function validRoute(fields: Record<string, unknown>): boolean {
  if ("schema_version" in fields && fields.schema_version !== 1) {
    return false;
  }
  if (!("route_code" in fields)) {
    return true;
  }

  const action = fields.action;
  if (!knownKey(routes, action)) {
    return false;
  }
  const allowed: readonly string[] = routes[action];
  return typeof fields.route_code === "string" && allowed.includes(fields.route_code);
}
