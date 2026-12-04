import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { once } from "node:events";
import {
  ExactHederaScheme,
  createClientHederaSigner,
  PrivateKey,
} from "@x402/hedera";
import { database, one, type Database } from "../src/lib/db.js";
import {
  inputAllowed,
  decideSize,
  performance,
} from "../src/lib/accounting.js";
import { parseChoice } from "../src/lib/model.js";
import { makeServer } from "../src/server.js";
import {
  inspectProof,
  mirrorId,
  terms,
  wire,
  unpack,
  sell,
} from "../src/lib/payments.js";

test("evaluation accepts bounded choices and rejects unapproved fields, amounts and malformed responses", () => {
  for (const [action, bucket] of [
    ["hold", 0],
    ["buy", 1],
    ["sell", 3],
  ])
    assert.equal(
      parseChoice(JSON.stringify({ action, bucket, reason: "observed" }))
        .action,
      action,
    );
  for (const o of [
    { action: "buy", bucket: 0 },
    { action: "hold", bucket: 2 },
    { action: "borrow", bucket: 2 },
    { action: "sell", bucket: 1.2 },
    { action: "sell", bucket: 4 },
    { action: "buy", bucket: 1, to: "other" },
  ]) {
    assert.throws(() =>
      parseChoice(JSON.stringify({ ...o, reason: "observed" })),
    );
  }
  assert.throws(() => parseChoice("unstructured"));
  assert.equal(decideSize("buy", 3, 30n, 10n), 10n);
  assert.equal(decideSize("sell", 1, 30n, 10n), 3n);
});
test("operating budget accepts an exact fit, then blocks the next purchase", () => {
  assert.ok(inputAllowed(90n, 10n, 100n));
  assert.equal(inputAllowed(100n, 1n, 100n), false);
  assert.equal(inputAllowed(0n, 0n, 100n), false);
});
test("separate service margin and hold valuation, exact for large balances", () => {
  const start = { a: 10n ** 22n, b: 120n };
  const result = performance(
    start,
    { a: start.a - 100n, b: 180n },
    { a: 2n, b: 1n },
    5n,
    42n,
    4n,
    { a: 1n, b: 1n },
  );
  assert.equal(result.tradingPnlAfterRecordedCostsTinybars, 135n);
  assert.equal(result.holdPnlTinybars, 120n);
  assert.equal(result.excessAfterFeesTinybars, 15n);
  assert.equal(result.serviceMarginTinybars, 38n);
  assert.equal(
    performance(start, start, { a: 2n, b: 1n }, 0n, 42n, 4n, { a: 1n, b: 1n })
      .excessAfterFeesTinybars,
    0n,
  );
});
async function seed(db: Database) {
  await db.rows(
    "insert into generations(id,name,strategy,status,ceiling,service_account) values('g','v1.fleet.eth','trend','active',100,'0.0.20')",
  );
  await db.rows(
    "insert into decisions(id,gen,slot,status) values('d','g',0,'hold')",
  );
  await db.rows(
    "insert into reports(id,gen,decision_id,preview,content,price) values('r','g','d','preview','{}',100)",
  );
}
test("PostgreSQL constraints serialize trading slots, pending work and expense reservations", async () => {
  const db = await database("memory:");
  try {
    await seed(db);
    const attempt = () =>
      db.rows(
        "insert into decisions(id,gen,slot,status) values(gen_random_uuid()::text,'g',5,'started') on conflict do nothing returning id",
      );
    const results = await Promise.all([attempt(), attempt()]);
    assert.equal(results.flat().length, 1);
    assert.equal(
      (
        await db.rows(
          "insert into decisions(id,gen,slot,status) values('overlap','g',6,'started') on conflict do nothing returning id",
        )
      ).length,
      0,
    );
    await assert.rejects(
      db.atomic(async (q) => {
        await q.rows("update generations set status='retired' where id='g'");
        throw new Error("abort");
      }),
    );
    assert.equal(
      (await one(db, "select status from generations where id='g'")).status,
      "active",
    );
    await assert.rejects(
      db.rows(
        "insert into generations(id,name,strategy,status,ceiling) values('other','n','trend','active',1)",
      ),
    );
  } finally {
    await db.close();
  }
});
test("a generation can have only one paid input awaiting delivery across decision windows", async () => {
  const db = await database("memory:");
  try {
    await seed(db);
    await db.rows(
      "insert into decisions(id,gen,slot,status) values('next','g',1,'blocked')",
    );
    const reserve = (id: string, d: string) =>
      db.rows(
        `insert into x402_payments(tx_id,proof_hash,gen,decision_id,direction,payer,payee,amount,status)
      values($1,$1,'g',$2,'input','0.0.10','0.0.20',1,'pending')`,
        [id, d],
      );
    await reserve("first", "d");
    await assert.rejects(reserve("second", "next"));
    await db.rows(
      "update x402_payments set status='settled' where tx_id='first'",
    );
    await assert.rejects(reserve("second", "next"));
    await db.rows(
      "update x402_payments set consumed_by='d' where tx_id='first'",
    );
    await reserve("second", "next");
  } finally {
    await db.close();
  }
});
test("Hedera SDK builds a signed HBAR proof; wrong recipient, amount and sponsor fail", async () => {
  const t = terms("0.0.20", "100", "0.0.30");
  const key = PrivateKey.generateECDSA();
  const signer = createClientHederaSigner("0.0.10", key, {
    network: "hedera:testnet",
    nodeUrl: "127.0.0.1:50211",
  });
  const signed = await new ExactHederaScheme(signer).createPaymentPayload(2, t);
  const bytes = String(signed.payload.transaction);
  const inspected = inspectProof(bytes, t);
  assert.equal(inspected.payer, "0.0.10");
  assert.match(mirrorId(inspected.id), /^0\.0\.30-[0-9]+-[0-9]{9}$/);
  for (const fields of [
    { payTo: "0.0.21" },
    { amount: "101" },
    { extra: { feePayer: "0.0.31" } },
  ])
    assert.throws(() => inspectProof(bytes, { ...t, ...fields }));
  const db = await database("memory:");
  try {
    await seed(db);
    // Persist a settled entitlement to test redelivery, not a network receipt.
    const token = randomBytes(32).toString("hex");
    await db.rows(
      "insert into x402_payments(tx_id,proof_hash,gen,report_id,entitlement_hash,direction,payer,payee,amount,status) values($1,$2,'g','r',$3,'sale','0.0.10','0.0.20',100,'settled')",
      [
        inspected.id,
        inspected.hash,
        createHash("sha256").update(token).digest("hex"),
      ],
    );
    const header = wire({
      x402Version: 2,
      payload: signed.payload,
      accepted: t,
    });
    await assert.rejects(
      sell(
        db,
        { id: "r" },
        header,
        "https://unit.invalid/reports/r",
        "0".repeat(64),
      ),
    );
    assert.ok(
      await sell(
        db,
        { id: "r" },
        header,
        "https://unit.invalid/reports/r",
        token,
      ),
    );
    await assert.rejects(
      sell(
        db,
        { id: "other" },
        header,
        "https://unit.invalid/reports/other",
        token,
      ),
    );
  } finally {
    await db.close();
  }
});
test("HTTP service exposes real database rows without publishing paid content or a remote operator endpoint", async () => {
  const db = await database("memory:");
  await seed(db);
  const server = makeServer(db);
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const endpoint = server.address();
    assert.ok(endpoint && typeof endpoint !== "string");
    const origin = "http://127.0.0.1:" + endpoint.port;
    assert.equal((await fetch(origin + "/health")).status, 200);
    const data = await (await fetch(origin + "/agents/v1.fleet.eth")).json();
    assert.equal(data.reports[0].preview, "preview");
    assert.equal(data.reports[0].content, undefined);
    assert.equal((await fetch(origin + "/reports/missing")).status, 404);
    assert.equal(
      (await fetch(origin + "/api/operator", { method: "POST" })).status,
      405,
    );
  } finally {
    server.close();
    await db.close();
  }
});
test("payment headers have size and encoding guards", () => {
  assert.deepEqual(unpack(wire({ hello: "world" })), { hello: "world" });
  assert.throws(() => unpack("a".repeat(32001)));
  assert.throws(() => mirrorId("invalid"));
});
