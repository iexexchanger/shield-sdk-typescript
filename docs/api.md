# Shield API 2.0.0 · TypeScript operations

[Connect](../README.md) · [Integration guide](workflows.md) · [Examples](../examples/README.md)

Each call uses POST relative to the private connection URL. The SDK supplies the path and headers.
Use a separate reporting credential. When a row lists several scopes, one applicable scope is required.
A successful check returns a decision or observation. Only a current assessment can authorize an action.

## Checks

| Client call | Route | HTTP | Scope |
| --- | --- | --- | --- |
| `await shield.checks.assess(form, stepId)` | `/v1/assess` | 200 | `assess` |
| `await shield.checks.email(emailFeatures, stepId)` | `/v1/email/check` | 200 | `email` |
| `await shield.checks.ip(ip, stepId)` | `/v1/ip/check` | 200 | `ip` |

## Events

| Client call | Route | HTTP | Scope |
| --- | --- | --- | --- |
| `await shield.events.send(event, stepId)` | `/v1/events` | 202 | `events.backend` or `events.delivery` or `events.payment` or `events.operator` or `events` |

## Diagnostics

| Client call | Route | HTTP | Scope |
| --- | --- | --- | --- |
| `await shield.diagnostics.publish(snapshot)` | `/v1/diagnostics` | 202 | `events.backend` or `events` |

## Mail

| Client call | Route | HTTP | Scope |
| --- | --- | --- | --- |
| `await shield.mail.policy(nodeRef, stepId)` | `/v1/mail/policy` | 200 | `assess` |
| `await shield.mail.acknowledge(policy, stepId)` | `/v1/mail/policy/ack` | 200 | `assess` |

## Reports

| Client call | Route | HTTP | Scope |
| --- | --- | --- | --- |
| `await shield.reports.catalog(stepId)` | `/v1/reports/catalog` | 200 | `reports:read` |
| `await shield.reports.summary(query, stepId)` | `/v1/reports/summary` | 200 | `reports:read` |
| `await shield.reports.timeseries(query, stepId)` | `/v1/reports/timeseries` | 200 | `reports:read` |
| `await shield.reports.breakdown(query, stepId)` | `/v1/reports/breakdown` | 200 | `reports:read` |
| `await shield.reports.attempts(query, stepId)` | `/v1/reports/attempts` | 200 | `reports:details` |
| `await shield.reports.assessment(assessmentId, stepId)` | `/v1/reports/assessment` | 200 | `reports:details` |
| `await shield.reports.campaigns(query, stepId)` | `/v1/reports/campaigns` | 200 | `reports:campaigns` |
| `await shield.reports.campaign(campaignId, stepId)` | `/v1/reports/campaign` | 200 | `reports:campaigns` |
| `await shield.reports.registrations(query, stepId)` | `/v1/reports/registrations` | 200 | `reports:read` |
| `await shield.reports.mail(query, stepId)` | `/v1/reports/mail` | 200 | `reports:read` |
| `await shield.reports.network(query, stepId)` | `/v1/reports/network` | 200 | `reports:read` |
| `await shield.reports.exchange(query, stepId)` | `/v1/reports/exchange` | 200 | `reports:read` |
| `await shield.reports.coverage(query, stepId)` | `/v1/reports/coverage` | 200 | `reports:read` |
| `await shield.reports.effectiveness(query, stepId)` | `/v1/reports/effectiveness` | 200 | `reports:quality` |
| `await shield.reports.usage(query, stepId)` | `/v1/reports/usage` | 200 | `reports:usage` |
| `await shield.reports.changes(cursor, pageSize, stepId)` | `/v1/reports/changes` | 200 | `reports:sync` |

## Exports

| Client call | Route | HTTP | Scope |
| --- | --- | --- | --- |
| `await shield.exports.create(reportName, query, format, stepId)` | `/v1/reports/exports/create` | 200 | `reports:export` |
| `await shield.exports.status(exportId)` | `/v1/reports/exports/status` | 200 | `reports:export` |
| `await shield.exports.download(exportId)` | `/v1/reports/exports/download` | 200 | `reports:export` |
| `await shield.exports.cancel(exportId, stepId)` | `/v1/reports/exports/cancel` | 200 | `reports:export` |

Generated from the Shield OpenAPI contract and the interactive SDK examples.
