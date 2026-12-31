# Run the Shield examples

Start in the **source package** root. Configure the [server settings](../docs/workflows.md#bind-one-connection) before making requests. These examples use your connection and consume its quota. Use a controlled fixture for development. No example creates a real account or order.

```sh
npm install --ignore-scripts
npm run build
```

## Inspect an email domain

Set `SHIELD_MAIL_DOMAIN` to a recipient domain and `SHIELD_STEP_ID` to a saved unique operation key. The credential needs the `email` scope.

```sh
node examples/inspect-domain.mjs
```

## Assess an operation

Build a single request with `Shield.local().checks.prepareScreen(input)` and save its JSON. A raw string keeps its original value in that file. Use local features to persist references instead.

Use an `assess` grant and a **new** `SHIELD_STEP_ID`. Save a server-prepared JSON document for the current step in a private file outside this checkout. Include the actual action, attempt and flow identifiers, channel, timestamp and action-specific context. Use the same file and key only when recovering that step.

```sh
node examples/assess.mjs < "$SHIELD_ATTEMPT_FILE"
```

Exit code `0` means a current report permits the site to apply its local checks. Code `2` stops the operation. Code `1` indicates a technical failure. The example prints the mode and decision without customer data.

## Discover reports

Switch to a reporting connection with `reports:read`. This command lists available method names without reading individual attempts.

```sh
node examples/catalog.mjs
```

## Verify a source checkout

```sh
npm run typecheck
npm run test:unit
npm pack
```

The Git checkout includes the fixtures for these tests. Run them from the repository root. The runtime package excludes the test suite and its fixtures.
