import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { Shield } from "../dist/index.js";

const local = Shield.local();

/*
 * PHP and Go consume the same heuristic vectors. Provider-specific relay exceptions are
 * applied by the server after local extraction.
 */
test("Mailbox heuristic contract", () => {
  const file = new URL("./fixtures/api/examples/names.json", import.meta.url);
  for (const [name, expected] of JSON.parse(readFileSync(file))) {
    const result = local.mail.features(name + "@mail.example", "s".repeat(32));
    assert.equal(result.generated_name_signal, expected);
  }
});
