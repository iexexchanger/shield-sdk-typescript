#!/usr/bin/env node
import { connectionCheck } from "./modules/diagnostics/connection-check.js";
import { uniqueFields } from "./core/protocol/json.js";

/**
 * Read site diagnostics from bounded standard input instead of command-line arguments.
 * Never echo a malformed document or a partial record when reporting an error.
 */
try {
  if (process.argv.length !== 2) {
    throw new Error();
  }
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of process.stdin) {
    size += part.length;
    if (size > 16384) {
      throw new Error();
    }
    parts.push(part);
  }
  const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    Buffer.concat(parts),
  );
  const snapshot: unknown = JSON.parse(raw);
  if (!uniqueFields(raw, "integers")) {
    throw new Error();
  }
  const report = connectionCheck(snapshot);
  process.stdout.write(JSON.stringify(report) + "\n");
  process.exitCode = report.status === "consistent" ? 0 : 1;
} catch {
  process.stderr.write("invalid_site_diagnostics\n");
  process.exitCode = 2;
}
