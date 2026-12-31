import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Shield } from "../dist/index.js";

const local = Shield.local();

test("Protects confirmations from passive views, other sessions and automatic requests", async () => {
  const { context, secret, message, proof } = JSON.parse(
    readFileSync(new URL("./fixtures/sdk/mail-permit-contract.json", import.meta.url)),
  );
  const permit = local.mail.permit(context, secret);
  const other = local.mail.permit({ ...context, subject: "another" }, secret);
  let calls = 0;
  const tx = {
    inTransaction: true,
    scalar: async (sql, args) => {
      calls++;
      assert.equal(args[1], message);
      assert.ok(!args.includes(proof));
      return "confirmed";
    },
  };
  assert.equal(permit.message, message);
  assert.equal(permit.proof(), proof);
  assert.ok(!JSON.stringify(permit).includes(proof));
  for (const method of ["HEAD", "GET", "DELETE"]) {
    assert.equal(await permit.confirm(tx, proof, method, true, true), false);
  }
  assert.equal(await permit.confirm(tx, proof, "POST", false, true), false);
  assert.equal(await permit.confirm(tx, proof, "POST", true, false), false);
  assert.equal(await other.confirm(tx, proof, "POST", true, true), false);
  const payment = local.mail.permit({ ...context, purpose: "payment" }, secret);
  await assert.rejects(payment.offer(tx));
  assert.throws(() => payment.proof());
  assert.equal(calls, 0);
  assert.equal(await permit.confirm(tx, proof, "POST", true, true), true);
  assert.equal(calls, 1);
});
