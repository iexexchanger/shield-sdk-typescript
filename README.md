# Shield SDK for TypeScript

1.1.0 is in development for Shield HTTP contract 1.0. The service validates supplied observations and returns a risk report. Your site owns every business decision.

This branch changes the client API. Existing registry releases use a different request and response format. Use a checkout of this branch for the examples below.

[Installation](docs/installation.md) · [Architecture](docs/architecture.md) · [API](docs/api.md) · [Using reports](docs/workflows.md)

## Analyze an input

Use your private connection URL including its /shield/s/ path and a server-side test credential. This example requires permission to submit a raw email address. Each call is a separate check.

```ts
import { Shield } from "@iexexchanger/shield";

const shield = Shield.connect({ apiKey, baseUrl, environment: "test" });
const report = await shield.checks.screen({ email: "demo@example.org" });
const custom = await shield.checks.screen({
  label: "sample",
  marks: ["api"],
  behavior: { automated: true },
  risk_settings: { thresholds: [5, 15, 25, 35, 45, 55], weights: { automation: 47 } }
});
console.log(custom);
```

The first report inherits the project settings. The second scores 47 points in R5. An optional server-selected `label` can select a named rule in your project. Keys are case-sensitive. Unbound labels use the project defaults. Optional `marks` annotate the report without affecting scoring. Only send per-request settings when the plan allows overrides.

The response includes `risk_percent` (the score on a 0–100 scale), `risk_level` (`low`, `medium`, `high`, or optional `critical`), `risk_band`, and `risk_band_name` (two to seven detailed ranges). In `levels`, keep these exact names in order. Set each inclusive `min` in ascending order, starting at zero. Only detailed `band_names` can be renamed. Missing measurements yield null scores. The percentage is not a probability. A matched rule also returns `label_name` and `rule_name`. Each scale and weight identifies its source, in order of precedence `request`, `rule`, `project`, `admin`, `system`. On a match, `signal_level` classifies the configured weight. A correlated signal may contribute zero points even if it matched. Your backend owns the business decision and payment verification.

[MIT](LICENSE) © 2027 iEXExchanger

## Email domain lists

When an email domain and a configured policy are available, `report.domain_policy` identifies the settings source (`project` or `rule`) and the exact match (`allow`, `deny`, or `none`). An unlisted domain passes unless the project requires an allowlist match. Check `domain_allowed` and `level_allowed` separately. The latter is null when there is no level filter or no risk assessment. When the policy is absent, no list result is available. These fields leave the score unchanged. Your server decides what to do with them.
