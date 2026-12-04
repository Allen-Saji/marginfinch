import { getAddress, type Hex } from "viem";
import { database, one } from "./lib/db.js";
import { json, natural, required } from "./lib/config.js";
import {
  administrative,
  assertNetwork,
  deploy,
  deployments,
  market,
  quote,
  rpc,
  serviceAccount,
} from "./lib/chain.js";
import { feeSponsor, reconcilePayment } from "./lib/payments.js";
import { resolveAgent, publishAgent } from "./lib/ens.js";
import {
  finishRetirement,
  reconcileTrade,
  registerGeneration,
  rejectedProof,
  tick,
} from "./worker/engine.js";
import { bookRecovery, summary } from "./lib/summary.js";
import { audit } from "./lib/hcs.js";
import { buyReport } from "./lib/buyer.js";
import { model } from "./lib/model.js";

const [cmd, arg, extra] = process.argv.slice(2);
async function main() {
  if (cmd === "probe") {
    await assertNetwork();
    const d = await deployments(),
      m = await market(d);
    const [ab, ba, feePayer] = await Promise.all([
      quote(d.router, d.a, d.b, 1000000n),
      quote(d.router, d.b, d.a, 1000000n),
      feeSponsor(),
    ]);
    return {
      network: 296,
      deployments: d,
      market: m,
      routerQuoteForMillionBaseUnits: { aToB: ab, bToA: ba },
      feePayer,
    };
  }
  if (cmd === "model-eval") {
    const d = await deployments(),
      snap = await market(d);
    const previous = await market(d, BigInt(snap.block) - 20n);
    const runs = [];
    for (const strategy of ["trend", "reversion"]) {
      const decision = await model(
        strategy,
        { current: snap, previous },
        "Two timestamped observations from the same pool.",
      );
      runs.push({ strategy, decision });
    }
    return {
      snapshot: snap,
      previous,
      runs,
      mode: "read-only; model shape and numeric bounds validated",
    };
  }
  if (cmd === "buy-report") return buyReport(arg);
  if (cmd === "deploy") return deploy();
  if (cmd === "ens-read") return resolveAgent(arg);
  if (cmd === "ens-register" || cmd === "ens-records")
    return publishAgent(arg, cmd === "ens-register");
  const db = await database();
  try {
    if (cmd === "ens-sync") {
      const names = await db.rows(
        "select name,status from generations order by created_at",
      );
      const result = [];
      for (const g of names) {
        if (!g.name.endsWith("." + required("ENS_PARENT_NAME")))
          throw new Error("ENS parent mismatch");
        result.push(await publishAgent(g.name.split(".")[0], true, g.status));
      }
      return result;
    }
    if (cmd === "init") return { ready: true };
    if (cmd === "activate")
      return registerGeneration(
        db,
        getAddress(required("VAULT_ADDRESS")),
        required("GENERATION_NAME"),
        serviceAccount(),
        natural(required("COST_CEILING_TINYBARS"), "ceiling"),
      );
    if (cmd === "associate")
      return administrative(
        getAddress(required("VAULT_ADDRESS")),
        "associateTokens",
      );
    if (cmd === "tick") return tick(db);
    if (cmd === "audit") return audit(db, arg);
    if (cmd === "reconcile-payment") return reconcilePayment(db, arg);
    if (cmd === "pending")
      return db.rows(
        "select id,gen,status,tx_hash from decisions where status in ('started','pending','blocked') order by created_at",
      );
    if (cmd === "reconcile-trade" || cmd === "rebroadcast") {
      const row = await one(
        db,
        "select * from decisions where id=$1 and status='pending'",
        [arg],
      );
      const g = await one(db, "select * from generations where id=$1", [
        row.gen,
      ]);
      if (cmd === "rebroadcast") {
        await assertNetwork();
        return rpc.sendRawTransaction({ serializedTransaction: row.raw_tx });
      }
      return reconcileTrade(db, row, g);
    }
    if (cmd === "release-unsubmitted") {
      const row = await one(
        db,
        `update decisions set status='blocked' where id=$1 and status='started' and tx_hash is null
        and created_at < now()-interval '10 minutes' returning id`,
        [arg],
      );
      return row;
    }
    const g = await one(db, "select * from generations where name=$1", [arg]);
    if (cmd === "reconcile-recovery") return bookRecovery(db, g, extra as Hex);
    if (cmd === "performance") return summary(db, g);
    if (cmd === "record-cost") {
      // Durable bill ID prevents double counting when the command is retried.
      const bill = required("COST_RECEIPT_ID"),
        amount = natural(required("COST_TINYBARS"), "documented cost");
      if (!["trading", "service"].includes(extra))
        throw new Error("expected book: trading or service");
      return db.rows(
        `insert into ledger_entries(id,gen,book,entry_type,asset,amount,tx_ref)
        values($1,$2,$3,'shared_cost','HBAR',$4,$5) on conflict do nothing returning id`,
        ["cost:" + bill, g.id, extra, (-amount).toString(), bill],
      );
    }
    if (cmd === "reject-proof") return rejectedProof(db, g);
    if (
      cmd === "pause" ||
      cmd === "resume" ||
      cmd === "retire" ||
      cmd === "recover"
    ) {
      const hash = await administrative(getAddress(g.vault), cmd);
      if (cmd === "recover") await bookRecovery(db, g, hash);
      if (cmd === "retire") await finishRetirement(db, g);
      return hash;
    }
    throw new Error("unknown command");
  } finally {
    await db.close();
  }
}
try {
  console.log(json((await main()) ?? { ok: true }));
} catch (e) {
  // RPC/SDK errors may contain signed bytes or authenticated URLs. Show only safe diagnostics.
  const msg = e instanceof Error ? e.message : "operation failed";
  console.error(
    /^[A-Za-z0-9 _.,:;()/-]{1,160}$/.test(msg)
      ? msg
      : "Operation failed; inspect chain receipts and pending database records.",
  );
  process.exitCode = 1;
}
