import { Shield } from "@iexexchanger/shield";
const report = await Shield.fromEnvironment().checks.assess({
  label: "sample",
  marks: ["api"],
  behavior: { automated: true },
  risk_settings: { thresholds: [5, 15, 30, 55, 75, 95], weights: { automation: 47 } },
});
console.log(JSON.stringify(report));
