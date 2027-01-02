import { connectedReports } from "./modules/reports/api.js";
import type { Config } from "./core/configuration/options.js";
import { fromEnvironment } from "./core/configuration/environment.js";
import { resolveConnection } from "./core/configuration/settings.js";
import { createPipeline } from "./core/http/pipeline.js";
import { connectedChecks } from "./modules/checks/api.js";
import { networkTools } from "./modules/network/api.js";
import { prepareMail } from "./modules/mail/mail-profile.js";
import { ShieldError } from "./error.js";

/** Prepare pseudonymous features without access to a project credential. */
function local() {
  return Object.freeze({
    network: networkTools(),
    mail: {
      features(address: string, secret: string, smtpUtf8 = true) {
        return prepareMail(address, secret, smtpUtf8, (code) => new ShieldError(code));
      },
    },
  });
}

/** Connect to a single grant. No policy version or action is needed. */
function connect(options: Config) {
  const session = createPipeline(resolveConnection(options));
  return Object.freeze({
    ...local(),
    checks: connectedChecks(session),
    reports: connectedReports(session),
  });
}
export const Shield = Object.freeze({
  connect,
  local,
  fromEnvironment: (env: Readonly<Record<string, string | undefined>> = process.env) =>
    connect(fromEnvironment(env)),
});
export type Shield = ReturnType<typeof connect>;
