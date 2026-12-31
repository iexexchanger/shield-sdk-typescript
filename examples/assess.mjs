import { runShieldExample } from "./bootstrap.mjs";

/*
 * Read only a server-prepared attempt from private storage. A real application
 * must recheck permits immediately before committing the corresponding action.
 */
await runShieldExample(async (client) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 65536) throw new RangeError();
    chunks.push(chunk);
  }
  const attempt = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
  );
  const report = await client.checks.assess(attempt, process.env.SHIELD_STEP_ID ?? "");
  console.log(report.mode, report.decision);
  if (!client.checks.permits(report)) process.exitCode = 2;
});
