import { randomUUID } from "node:crypto";
import {
  BaseError,
  ContractFunctionRevertedError,
  encodeFunctionData,
  parseEventLogs,
  type Address,
  type Hex,
  type TransactionReceipt,
} from "viem";
import { one, type Database, type Query } from "../lib/db.js";
import {
  deployments,
  balances,
  market,
  state,
  prepare,
  quote,
  rpc,
  vaultABI,
  wallet,
  assertNetwork,
} from "../lib/chain.js";
import { json, natural, required } from "../lib/config.js";
import { BudgetExceeded, buyInput } from "../lib/payments.js";
import { decideSize } from "../lib/accounting.js";
import { model, type Choice } from "../lib/model.js";
import { audit } from "../lib/hcs.js";

export async function finishRetirement(db: Database, g: any) {
  if (!(await state(g.vault)).retired)
    throw new Error("retirement unconfirmed");
  await db.atomic(async (q) => {
    await q.rows("update generations set status='retired' where id=$1", [g.id]);
    await q.rows(
      `insert into generations(id,parent_id,name,strategy,status,ceiling,start_a,start_b)
      values($1,$2,$3,$4,'paper',$5,$6,$7) on conflict(parent_id) where parent_id is not null do nothing`,
      [
        randomUUID(),
        g.id,
        "challenger-" +
          g.id.slice(0, 8) +
          "." +
          g.name.split(".").slice(1).join("."),
        g.strategy === "trend" ? "reversion" : "trend",
        g.ceiling,
        g.start_a,
        g.start_b,
      ],
    );
  });
}
export async function registerGeneration(
  db: Database,
  vault: Address,
  name: string,
  service: string,
  ceiling: bigint,
) {
  await assertNetwork();
  const d = await deployments();
  const initialMark = await market(d);
  const [s, initial] = await Promise.all([
    state(vault),
    balances(vault, d, BigInt(initialMark.block)),
  ]);
  if (
    s.router !== d.router ||
    s.a !== d.a ||
    s.b !== d.b ||
    s.retired ||
    s.paused ||
    s.executor !== wallet("HEDERA_EXECUTOR_KEY").account.address ||
    initial.a + initial.b === 0n
  )
    throw new Error("vault configuration or funding mismatch");
  if (!/^[a-z0-9-]+\.[a-z0-9-]+\.eth$/.test(name))
    throw new Error("expected registered generation.parent.eth");
  const id = randomUUID();
  await db.atomic(async (q) => {
    await q.rows(
      `insert into generations(id,name,status,strategy,vault,executor,service_account,ceiling,start_a,start_b,opening_mark)
    values($1,$2,'active','trend',$3,$4,$5,$6,$7,$8,$9)`,
      [
        id,
        name,
        vault,
        s.executor,
        service,
        ceiling.toString(),
        initial.a.toString(),
        initial.b.toString(),
        json(initialMark),
      ],
    );
    await q.rows(
      `insert into generations(id,name,status,strategy,ceiling,start_a,start_b,opening_mark)
    values($1,$2,'paper','reversion',$3,$4,$5,$6)`,
      [
        id + "-comparison",
        "comparison-" +
          id.slice(0, 8) +
          "." +
          name.split(".").slice(1).join("."),
        ceiling.toString(),
        initial.a.toString(),
        initial.b.toString(),
        json(initialMark),
      ],
    );
  });
  return id;
}
async function scheduleTx(
  db: Database,
  id: string,
  kind: string,
  vault: Address,
  data: Hex,
  key: string,
  nonce: bigint,
  gas?: bigint,
) {
  const tx = await prepare(vault, data, key, gas);
  const rows = await db.rows(
    "update decisions set kind=$2,status='pending',tx_hash=$3,raw_tx=$4,nonce=$5 where id=$1 and status='started' returning id",
    [id, kind, tx.hash, tx.raw, nonce.toString()],
  );
  if (!rows.length) throw new Error("decision already claimed");
  await rpc.sendRawTransaction({ serializedTransaction: tx.raw });
}
async function saveReport(q: Query, d: any) {
  const price = natural(required("REPORT_PRICE_TINYBARS"), "report price");
  await q.rows(
    `insert into reports(id,gen,decision_id,preview,content,price) values($1,$2,$1,$3,$4,$5) on conflict do nothing`,
    [
      d.id,
      d.gen,
      "Strategy report for observation " + d.slot,
      json({
        decision: d.choice,
        snapshot: d.snapshot,
        tx: d.tx_hash,
        status: d.status,
      }),
      price.toString(),
    ],
  );
}
export async function reconcileTrade(db: Database, d: any, g: any) {
  await assertNetwork();
  const receipt = await rpc.getTransactionReceipt({ hash: d.tx_hash as Hex });
  await bookReceipt(db, d, g, receipt);
  if (receipt.status === "success" && d.kind === "retire")
    await finishRetirement(db, g);
  await audit(db, d.id);
}
export async function bookReceipt(
  db: Database,
  d: any,
  g: any,
  receipt: TransactionReceipt,
) {
  if (
    receipt.transactionHash.toLowerCase() !== d.tx_hash.toLowerCase() ||
    receipt.to?.toLowerCase() !== g.vault.toLowerCase()
  )
    throw new Error("receipt does not belong to decision");
  const ok = receipt.status === "success";
  if (d.kind === "reject" && ok)
    throw new Error("retired executor unexpectedly traded");
  const fill = parseEventLogs({
    abi: vaultABI,
    eventName: "SwapExecuted",
    logs: receipt.logs.filter(
      (l) => l.address.toLowerCase() === g.vault.toLowerCase(),
    ),
  })[0];
  if (
    ok &&
    d.kind === "trade" &&
    (!fill || fill.args.orderNonce !== BigInt(d.nonce))
  )
    throw new Error("missing matching vault event");
  const status = ok ? "confirmed" : "reverted";
  await db.atomic(async (q) => {
    const changed = await q.rows(
      "update decisions set status=$2,raw_tx=null where id=$1 and status='pending' returning id",
      [d.id, status],
    );
    if (!changed.length) return;
    const add = async (
      suffix: string,
      asset: string,
      amount: bigint,
      type: string,
    ) =>
      q.rows(
        `insert into ledger_entries
      (id,gen,book,entry_type,asset,amount,tx_ref,fee_payer) values($1,$2,'trading',$3,$4,$5,$6,$7)`,
        [
          d.id + suffix,
          g.id,
          type,
          asset,
          amount.toString(),
          d.tx_hash,
          receipt.from,
        ],
      );
    if (fill && ok) {
      await add(
        "/in",
        fill.args.aToB ? "WHBAR" : "SAUCE",
        -fill.args.amountIn,
        "swap",
      );
      await add(
        "/out",
        fill.args.aToB ? "SAUCE" : "WHBAR",
        fill.args.amountOut,
        "swap",
      );
    }
    const wei = receipt.gasUsed * receipt.effectiveGasPrice;
    await add("/fee", "HBAR", -((wei + 9999999999n) / 10000000000n), "fee");
    if (d.kind === "trade" && ok) await saveReport(q, { ...d, status });
  });
}
export async function tick(db: Database) {
  await assertNetwork();
  const [submitted] = await db.rows(
    "select * from decisions where status='pending' order by created_at limit 1",
  );
  if (submitted) {
    await reconcileTrade(
      db,
      submitted,
      await one(db, "select * from generations where id=$1", [submitted.gen]),
    );
    return;
  }
  const [g] = await db.rows("select * from generations where status='active'");
  if (!g) {
    await paperTick(db);
    return;
  }
  const [pending] = await db.rows(
    "select * from decisions where gen=$1 and status in ('started','pending')",
    [g.id],
  );
  if (pending) {
    if (pending.status === "pending") await reconcileTrade(db, pending, g);
    return;
  }
  const s = await state(g.vault);
  if (s.retired) {
    await finishRetirement(db, g);
    return;
  }
  if (s.paused) return;
  const id = randomUUID(),
    slot = Math.floor(Date.now() / 60000);
  const inserted = await db.rows(
    "insert into decisions(id,gen,slot,status) values($1,$2,$3,'started') on conflict do nothing returning id",
    [id, g.id, slot],
  );
  if (!inserted.length) {
    await paperTick(db);
    return;
  }
  try {
    const d = await deployments(),
      snap = await market(d);
    const inventory = await balances(g.vault, d, BigInt(snap.block));
    const [previous] = await db.rows(
      "select snapshot from decisions where gen=$1 and id<>$2 and snapshot is not null order by slot desc limit 1",
      [g.id, id],
    );
    const evidence = {
      ...snap,
      inventory,
      prior: previous?.snapshot
        ? {
            a: previous.snapshot.a,
            b: previous.snapshot.b,
            timestamp: previous.snapshot.timestamp,
          }
        : null,
    };
    await db.rows("update decisions set snapshot=$2 where id=$1", [
      id,
      json(evidence),
    ]);
    const observation = await buyInput(db, g, id);
    const choice = await model(g.strategy, evidence, observation.input);
    await db.rows("update decisions set choice=$2 where id=$1", [
      id,
      json({
        ...choice,
        inputTx: observation.txId,
        model: required("MODEL_ID"),
      }),
    ]);
    if (choice.action === "hold") {
      await db.atomic(async (q) => {
        const row = await one(
          q,
          "update decisions set status='hold' where id=$1 returning *",
          [id],
        );
        await saveReport(q, row);
      });
      await audit(db, id);
      return;
    }
    if (Date.now() / 1000 - snap.timestamp > 90)
      throw new Error("stale decision");
    const buy = choice.action === "buy",
      size = decideSize(
        choice.action,
        choice.bucket,
        buy ? s.capA : s.capB,
        buy ? inventory.a : inventory.b,
      );
    if (size <= 0n) throw new Error("insufficient inventory");
    const output = await quote(
      d.router,
      buy ? d.a : d.b,
      buy ? d.b : d.a,
      size,
    );
    const data = encodeFunctionData({
      abi: vaultABI,
      functionName: "executeSwap",
      args: [
        buy,
        size,
        output - output / 200n,
        BigInt(Math.floor(Date.now() / 1000) + 60),
        s.nonce,
      ],
    });
    await scheduleTx(
      db,
      id,
      "trade",
      g.vault,
      data,
      "HEDERA_EXECUTOR_KEY",
      s.nonce,
    );
  } catch (err) {
    if (err instanceof BudgetExceeded) {
      try {
        await db.rows("update decisions set choice=$2 where id=$1", [
          id,
          json({ reason: "next input exceeds operating budget" }),
        ]);
        await scheduleTx(
          db,
          id,
          "retire",
          g.vault,
          encodeFunctionData({ abi: vaultABI, functionName: "retire" }),
          "HEDERA_GUARDIAN_KEY",
          s.nonce,
        );
      } catch (e) {
        await blockStarted(db, id);
        throw e;
      }
    } else {
      await blockStarted(db, id);
      throw err;
    }
  }
}
async function blockStarted(db: Database, id: string) {
  await db.rows(
    "update decisions set status='blocked' where id=$1 and status='started'",
    [id],
  );
}
export async function paperTick(db: Database) {
  const [g] = await db.rows(
    "select * from generations where status='paper' and not exists(select 1 from decisions where gen=generations.id and slot=$1) order by created_at desc limit 1",
    [Math.floor(Date.now() / 60000)],
  );
  if (!g) return;
  const slot = Math.floor(Date.now() / 60000);
  const d = await deployments();
  const [incumbent] = await db.rows(
    "select d.snapshot from decisions d join generations g on g.id=d.gen where g.status='active' and d.slot=$1 and d.snapshot is not null limit 1",
    [slot],
  );
  const snap = incumbent?.snapshot ?? (await market(d));
  await db.rows(
    "update generations set opening_mark=$2 where id=$1 and opening_mark is null",
    [g.id, json(snap)],
  );
  const id = randomUUID();
  const claimed = await db.rows(
    "insert into decisions(id,gen,slot,status,snapshot) values($1,$2,$3,'started',$4) on conflict do nothing returning id",
    [id, g.id, slot, json(snap)],
  );
  if (!claimed.length) return;
  try {
    const [prev] = await db.rows(
      "select choice,snapshot from decisions where gen=$1 and status='paper' order by slot desc limit 1",
      [g.id],
    );
    const funds = {
      a: BigInt(prev?.choice.balance.a ?? g.start_a),
      b: BigInt(prev?.choice.balance.b ?? g.start_b),
    };
    const decision: Choice = await model(
      g.strategy,
      { current: snap, previous: prev?.snapshot ?? null, inventory: funds },
      "paper evaluation using observable pool reserves",
    );
    const buy = decision.action === "buy",
      available = buy ? funds.a : funds.b;
    const amount = decideSize(
      decision.action,
      decision.bucket,
      available / 10n,
      available,
    );
    const out = amount
      ? await quote(d.router, buy ? d.a : d.b, buy ? d.b : d.a, amount)
      : 0n;
    if (buy) {
      funds.a -= amount;
      funds.b += out;
    } else {
      funds.b -= amount;
      funds.a += out;
    }
    await db.rows("update decisions set status='paper',choice=$2 where id=$1", [
      id,
      json({
        ...decision,
        balance: funds,
        quotedIn: amount,
        quotedOut: out,
        simulated: true,
      }),
    ]);
  } catch (e) {
    await blockStarted(db, id);
    throw e;
  }
}
export async function rejectedProof(db: Database, g: any) {
  const s = await state(g.vault);
  if (!s.retired) throw new Error("retirement must already be confirmed");
  const d = await deployments(),
    inv = await balances(g.vault, d);
  const buy = inv.a > 0n,
    cap = buy ? s.capA : s.capB,
    available = buy ? inv.a : inv.b;
  const amount = cap < available ? cap : available;
  if (amount <= 0n) throw new Error("collect proof before treasury recovery");
  const out = await quote(d.router, buy ? d.a : d.b, buy ? d.b : d.a, amount);
  const id = randomUUID();
  await db.rows(
    "insert into decisions(id,gen,slot,kind,status) values($1,$2,$3,'reject','started')",
    [id, g.id, Math.floor(Date.now() / 60000)],
  );
  try {
    const args = [
      buy,
      amount,
      out,
      BigInt(Math.floor(Date.now() / 1000) + 60),
      s.nonce,
    ] as const;
    const data = encodeFunctionData({
      abi: vaultABI,
      functionName: "executeSwap",
      args,
    });
    if (wallet("HEDERA_EXECUTOR_KEY").account.address !== s.executor)
      throw new Error("incorrect retired signer");
    try {
      await rpc.simulateContract({
        address: g.vault,
        account: s.executor,
        abi: vaultABI,
        functionName: "executeSwap",
        args,
      });
      throw new Error("retired transaction simulation succeeded");
    } catch (e) {
      const cause =
        e instanceof BaseError
          ? e.walk((x) => x instanceof ContractFunctionRevertedError)
          : null;
      if (
        !(cause instanceof ContractFunctionRevertedError) ||
        cause.data?.errorName !== "Inactive"
      )
        throw new Error("retirement failure reason unverified");
    }
    await scheduleTx(
      db,
      id,
      "reject",
      g.vault,
      data,
      "HEDERA_EXECUTOR_KEY",
      s.nonce,
      500000n,
    );
    const row = await one(db, "select * from decisions where id=$1", [id]);
    await rpc.waitForTransactionReceipt({ hash: row.tx_hash });
    await reconcileTrade(db, row, g);
    return row.tx_hash;
  } catch (e) {
    await blockStarted(db, id);
    throw e;
  }
}
