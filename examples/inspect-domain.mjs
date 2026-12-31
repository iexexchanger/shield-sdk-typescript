import { runShieldExample } from "./bootstrap.mjs";

/*
 * An inspection uses only the recipient domain. Use a complete assessment
 * when the application needs a decision for a specific business operation.
 */
await runShieldExample(async (client) => {
  const inspection = await client.checks.email(
    { domain: process.env.SHIELD_MAIL_DOMAIN ?? "" },
    process.env.SHIELD_STEP_ID ?? "",
  );
  console.log(inspection.message);
});
