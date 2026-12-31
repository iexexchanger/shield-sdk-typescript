# Inside the TypeScript SDK

[Quick start](../README.md) · [Operations](api.md) · [Application workflows](workflows.md)

## Public surface

Import `Shield` and `ShieldError` from the package root. The name `Shield` also describes a connected instance in type positions. A handler that only checks registrations can accept `Shield["checks"]`. Give an offline worker `LocalShield` to exclude remote operations at compile time and at runtime.

`Shield.connect` binds server settings to a private HTTP pipeline. `Shield.fromEnvironment` reads either an explicit map or the process environment once. Use a different instance for each project, revision, mode and grant. `Shield.local` builds the offline tools without credentials or a transport.

## Where to make a change

| Area | Owns |
| --- | --- |
| `src/index.ts` and `src/shield.ts` | Publish the package API and assemble its read-only modules |
| `src/modules/checks` | Construct assessments, validate returned evidence and apply the decision |
| `src/modules/mail` and `network` | Derive local features and manage mail policy |
| `src/modules/integration`, `events` and `diagnostics` | Prepare application journals, submit outcomes and reconcile snapshots |
| `src/modules/reports` and `exports` | Validate report windows, paginate snapshots and verify downloads |
| `src/modules/registration`, `exchange` and `webhooks` | Handle local sessions, reserve intents and incoming messages |
| `src/core/configuration` | Read settings and separate the private connection from project context |
| `src/core/protocol` | Bind paths, fields, language and keys to immutable request bytes |
| `src/core/http` | Execute bounded requests and interpret the service envelope |

Each module has an `api.ts`. Its public methods use the module's own input types and receipt checks. Keep feature logic here. The shared HTTP pipeline only needs the operation and its result decoder.

## Read an assessment

Use the `Report` type exported by the package. Every field belongs to the same immutable assessment. The API field names stay intact, so an event worker and the order handler can refer to the same identifiers.

| Question | Fields or method |
| --- | --- |
| Which decision should an event reference? | `assessment_id` identifies the decision. `attempt_id` links steps and `flow_id` links related attempts. |
| May the site proceed now? | `shield.checks.permits(report)` evaluates the decision, mode and expiration at commit time. |
| Was risk measured? | Check `assessment_status` before reading `risk_score`. An unassessed step has no score. A measured zero is valid. |
| What should a rule use? | Branch on `reason_codes`. Keep `message` for human readers. |

An `Inspection` describes a single signal and cannot authorize a business operation. A historical assessment from `reports.assessment` is for reconciliation. Only use the current decision from `checks.screen` or `checks.assess` to authorize the corresponding step.

## Trace a registration

1. `shield.checks.screen(input)` prepares one attempt for an email, a visitor IP or both. For a durable job use `prepareScreen` first, persist the attempt and step key, then call `assess`.
2. The module defines an operation with the payload, field validator and decoder for that call. The protocol captures the input once. The generated status table restricts the accepted path and response status.
3. Each call gets its own deadline. A transient failure can retry the original bytes within that deadline. Concurrent requests have separate retry state.
4. The decoder checks the reply against the submitted data. A malformed receipt rejects with `ShieldError`. A completed denial resolves to a `Report`.
5. Call `shield.checks.permits(report)` before committing the action. Save a confirmed outcome in the same business transaction and deliver the event after commit.

Use [the source tests](../examples/README.md#verify-a-source-checkout) to exercise type declarations, callbacks and runtime behavior. Include an invalid payload, a matching receipt and a mismatched receipt for a new network operation.
