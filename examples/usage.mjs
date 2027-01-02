import { Shield } from "@iexexchanger/shield";
const usage = await Shield.fromEnvironment().reports.usage({
  from: new Date(Date.now() - 86400000).toISOString(),
  to: new Date().toISOString(),
});
console.log(usage);
