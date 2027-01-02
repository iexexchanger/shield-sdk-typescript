import { Shield, type Input, type Report, type UsageSnapshot } from "../dist/index.js";
declare const client: ReturnType<typeof Shield.connect>;
const minimal: Input = { behavior: { automated: false } };
const report: Promise<Report> = client.checks.assess(minimal);
client.checks.screen({
  email: "demo@example.org",
  label: "custom",
  risk_settings: { weights: { vpn: 0 }, thresholds: [2, 10, 25, 45, 70, 80] },
});
// @ts-expect-error Business instructions are not input fields.
client.checks.assess({ action: "signup", ...minimal });

client.checks.assess({ ...minimal, risk_settings: { thresholds: [30, 60] } });
// @ts-expect-error At least one threshold is required.
client.checks.assess({ ...minimal, risk_settings: { thresholds: [] } });
// @ts-expect-error The SDK cannot decide whether to proceed.
(await report).decision;
client.checks.email({ domain: "example.org" }, "mail", { label: "mail", marks: ["sample"] });
client.checks.ip({ ip_ref: "a".repeat(64) }, "network", { risk_settings: { weights: { vpn: 0 } } });
// @ts-expect-error A separate email check cannot include behavior measurements.
client.checks.email({ domain: "example.org" }, "mail", { behavior: { automated: true } });
const usage: Promise<UsageSnapshot> = client.reports.usage({
  from: "2027-01-01T00:00:00Z",
  to: "2027-01-01T01:00:00Z",
});
// @ts-expect-error A connection may not see the shared balance.
const remaining: number = (await usage).balance.available;
