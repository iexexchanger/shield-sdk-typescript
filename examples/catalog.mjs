import { runShieldExample } from "./bootstrap.mjs";

/*
 * Discover the available report methods with a reporting credential.
 * No individual customer activity is requested by this example.
 */
await runShieldExample(async (client) => {
  const catalog = await client.reports.catalog();
  console.log(catalog.methods.join("\n"));
});
