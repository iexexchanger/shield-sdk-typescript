import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Shield } from "../dist/index.js";

const local = Shield.local();

/**
 * Generate a fresh, closed reporting interval for each process. Keeping the fixture
 * local prevents a previous CLI check from mutating the next test's timestamps.
 */
export function diagnosticsWindow() {
    const end = Math.floor(Date.now() / 3600000) * 3600000;
    const hour = (offset) => new Date(end + offset * 3600000).toISOString().replace(".000", "");
    const data = JSON.parse(
        readFileSync(new URL("./fixtures/sdk/site-diagnostics-contract.json", import.meta.url)),
    );
    data.period_start = hour(-1);
    data.period_end = hour(0);
    return { data, hour };
}

/**
 * Both executables must agree with the in-process reference on exact counters, exit
 * statuses and invalid input handling. No site configuration is read by either command.
 */
export function checkCommand(command, path) {
    const { data } = diagnosticsWindow();
    const check = local.diagnostics.inspect(data);
    const run = (input) =>
        spawnSync(command, [fileURLToPath(new URL(path, import.meta.url))], {
            encoding: "utf8",
            input,
        });
    const valid = run(JSON.stringify(data));
    assert.equal(valid.status, 1, valid.stderr);
    assert.deepEqual(JSON.parse(valid.stdout), check);
    /*
     * Reject fractional and exponential counter tokens before JSON.parse can convert them into
     * integer values indistinguishable from valid measurements.
     */
    for (const bad of [
        "invalid",
        "x".repeat(20000),
        JSON.stringify({ ...data, key: "private" }),
        '{"schema_version":1,' + JSON.stringify(data).slice(1),
        JSON.stringify(data).replace('"schema_version":1', '"schema_version":1.0'),
        JSON.stringify(data).replace('"attempts":10', '"attempts":1e1'),
        JSON.stringify(data).replace('"attempts":10', '"attempts":10.00000000000000001'),
    ]) {
        const result = run(bad);
        assert.equal(result.status, 2, result.stderr);
        assert.equal(result.stdout, "");
        assert.doesNotMatch(result.stderr, /private/);
    }

    /*
     * A successful reconciliation requires matching dispatches. An unrelated receipt can
     * arrive in a window in which this project sent no mail at all.
     */
    const clean = structuredClone(data);
    for (const route of clean.routes) {
        for (const key of Object.keys(route)) {
            if (key !== "action") route[key] = 0;
        }
    }
    Object.assign(clean.routes[0], { entries: 1, attempts: 1, assessed: 1 });
    clean.mail = {
        sent: 0,
        delivered: 0,
        verified: 0,
        bounced: 0,
        complaints: 0,
        missing: 0,
        quarantined: 0,
        sender_dns: "unknown",
    };
    const consistent = run(JSON.stringify(clean));
    assert.equal(consistent.status, 0, consistent.stderr);
    assert.equal(JSON.parse(consistent.stdout).status, "consistent");
    clean.mail.quarantined = 3;
    const mismatch = run(JSON.stringify(clean));
    assert.equal(mismatch.status, 1, mismatch.stderr);
    assert.deepEqual(JSON.parse(mismatch.stdout).issues, [
        { reason: "mail_quarantined", affected: 3 },
    ]);
}
