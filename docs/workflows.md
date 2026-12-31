# Shield integration guide

[Quick start](../README.md) · [Operations and permissions](api.md) · [Executable examples](../examples/README.md)

## Bind one connection

Use `Shield.connect({ ... })` to pass settings directly from your application. The [connection example](../README.md#connect) uses `apiKey`, `baseUrl`, `policyVersion` and `mode`. For a domain-bound key, also supply `domain`.

### Optional environment settings

`Shield.fromEnvironment()` reads server settings once. Supply a trusted settings map to isolate a particular site. A supplied map replaces the process environment completely. Construct another client for reports or when the policy revision changes.

| Setting | Value |
| --- | --- |
| `SHIELD_URL` | Exact HTTPS URL ending in `/s/` and the 64-character route from the dashboard. Omit the trailing slash and `/v1`. |
| `SHIELD_API_KEY` | Private key for that route and grant. Keep both values out of logs, traces and client-side code. |
| `SHIELD_MODE` | `shadow` or `enforce` for the protected action. Keep separate clients for actions with different modes. |
| `SHIELD_POLICY_VERSION` | Active positive decimal revision, for example `3`. |
| `SHIELD_DOMAIN` | Optional domain of the calling site. Set it for a domain-bound grant. It is independent of the email domain. |
| `SHIELD_LANGUAGE` | Optional `en` or `ru`. A per-call override only affects that request. Use stable codes for logic. |
| `SHIELD_ENVIRONMENT` | Defaults to `live`. Only isolated test grants use `test`. |

For custom settings pass a typed `Config` to `Shield.connect(config)`. The built-in transport uses Node fetch with manual redirects. Configure private certificate trust at Node startup using `NODE_EXTRA_CA_CERTS`. Keep this package in the server process.

## Choose a resource

Both `shield` and `Shield.local()` expose local methods. The latter does not read process settings, issue HTTP requests or retain any supplied secret. Stateful objects returned by factories belong to the application.

| Resource | Local work | Connected work |
| --- | --- | --- |
| `checks` | Prepare a step, interpret decisions and risk bands | Assess or inspect individual signals |
| `mail` | Derive features and manage sender permits | Retrieve and acknowledge sender policy |
| `network` | Resolve trusted origins and derive network references | — |
| `registration` | Build signup sessions and privilege policies | — |
| `exchange` | Manage reserve intents and local failure handling | — |
| `integration` | Prepare site context and journal operations | — |
| `webhooks` | Verify incoming deliveries | — |
| `diagnostics` | Inspect site coverage | Publish aggregate diagnostics |
| `reports` | Forecast check volumes | Read a snapshot or change feed |
| `events` | — | Submit outcomes |
| `exports` | — | Create, inspect, download or cancel a job |

## Protect one action

Use `checks.screen(input)` when the whole operation fits in one invocation. The SDK sends one assessment for one or both signals. A missing action defaults to `auth.register`, the channel to `api`, and the timestamp to the current time. The generated attempt identifier also supplies the default flow, operation key and transient guest session. Set a stable server-side actor and flow if they already exist.

An email string is transmitted in `email.address` and an IP string in `network.ip`. Both require explicit permissions. A reference from `mail.features()` or `network.extract()` stays in that form, even on rejection. A site sending raw data must be authorized to do so. Keep reference secrets on the server.

### Prepare a repeatable assessment

For a job that might resume after an interruption, prepare its request once. The short form generates new defaults on each call, so a key alone cannot reproduce its original bytes.

```ts
import type { Assessment, ScreenInput, Shield } from "@iexexchanger/shield-sdk-typescript";

/**
 * The storage callback must finish before the first submission. Recover a pending
 * attempt by loading the original document and calling assess with the same key.
 */
export async function startStep(
  shield: Shield,
  input: ScreenInput,
  save: (attempt: Assessment, key: string) => Promise<void>,
) {
  const checks = shield.checks;
  const attempt = checks.prepareScreen(input);
  const key = attempt.attempt_id;
  await save(attempt, key);
  return checks.assess(attempt, key);
}
```

Protect saved attempts as sensitive data. A prepared document containing raw input retains those values. Preserve the key, payload, field order, connection revision and language across retries.

1. Derive the action, channel, attempt, flow, step and timestamp on the server. Resolve a public IP only through your trusted proxy configuration. Ignore request-supplied site or policy settings.
2. Use `shield.mail.features(address, salt)` locally. Supply a separate random project secret of at least 32 bytes. Persist the resulting features with the request. Never send the raw mailbox or the secret as a reference.
3. Save the exact payload, revision and operation key before sending. A key starts with a letter or digit and contains up to 80 ASCII letters, digits, underscores or hyphens. Use a new key for every new step or event.
4. Call `shield.checks.assess(attempt, stepId)`. Apply `shield.checks.permits(report)` before the transaction commits. Expired results stop both modes. In `shadow` the site's local policy decides. In `enforce` a current allow is also required.
5. Persist a confirmed outcome with the business transaction and send it after commit via `shield.events.send(event, eventKey)`. Link it using `report.assessment_id`. Reuse the same event and key for delivery retries.

A successful email or IP inspection provides an observation only. A null risk score means the operation was not assessed. Keep detailed evidence private and return a neutral response to the visitor.

## Recover a failed request

A timeout, an unclassified gateway failure or a `commit_unknown` response leaves the operation unresolved. A later refusal can occur before Shield looks up the original key. The SDK keeps `reconcile` as the recovery action across automatic retries and reports the latest HTTP status and delay. For retries in separate processes, store the unresolved state alongside the original request until a matching receipt arrives.

Catch `ShieldError` at the application boundary. Inspect `status`, `retryable`, `userMessage` and `recoveryAction()` without logging the raw response. A technical error cannot authorize a transaction.

| Action | Application responsibility |
| --- | --- |
| `deny` | Stop. Inspect grant, quota or input. Check `quotaExhausted()` before scheduling another attempt. |
| `refresh` | Refresh the active policy and prepare a new operation under that revision. |
| `reconcile` | Check the outstanding attempt. Retry the same step with unchanged bytes and key if recovery calls for it. |
| `wait` | Defer only when `recoveryAction("defer")` permits it. Respect the wait interval. |

Transport `retryAfterMs` is in milliseconds. A business limit uses `retry_after_seconds` in seconds. The default deadline is 3,000 ms with zero retries. Up to two retries share the same 100–10,000 ms deadline.

## Read a consistent report

Use the reporting key with `shield.reports.catalog()` to discover available methods. Supply RFC 3339 timestamps for the inclusive `from` and exclusive `to` bounds. Count `attempt` for initial checks or `assessment` to include follow-ups. A projected time series contains just the requested `include` sections. Omitted sections are unknown.

`pages()` iterates attempts, campaigns, time series and breakdowns while checking cursor progress and snapshot continuity. For `changes()`, save each cursor after its records commit. Preserve version identifiers as strings.

Create an export using a dedicated operation key without pagination fields. Poll `status()` before `download()`. The SDK checks length and digest and returns a Node.js `Buffer` with the original compression. Use another persisted key to cancel a job.

See [Architecture](architecture.md) for the request lifecycle and module boundaries.
