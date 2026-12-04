import { parseEventLogs, type Hex } from "viem";
import {
  market,
  deployments,
  balances,
  rpc,
  vaultABI,
  assertNetwork,
} from "./chain.js";
import { performance } from "./accounting.js";
import { type Query, type Database } from "./db.js";
export async function summary(q: Query, g: any) {
  const entries = await q.rows(
    "select book,asset,entry_type,sum(amount)::text as total from ledger_entries where gen=$1 group by book,asset,entry_type",
    [g.id],
  );
  const total = (asset: string, type: string, book?: string) =>
    BigInt(
      entries.find(
        (e) =>
          e.asset === asset &&
          e.entry_type === type &&
          (!book || e.book === book),
      )?.total ?? 0,
    );
  const [exit] = await q.rows(
    "select tx_ref from ledger_entries where gen=$1 and entry_type='withdrawal' order by created_at desc limit 1",
    [g.id],
  );
  const closedAt =
    exit && g.status === "retired"
      ? (await rpc.getTransactionReceipt({ hash: exit.tx_ref })).blockNumber
      : undefined;
  const d = await deployments(),
    mark = await market(d, closedAt);
  const initial = { a: BigInt(g.start_a), b: BigInt(g.start_b) };
  const expected = {
    a: initial.a + total("WHBAR", "swap") + total("WHBAR", "withdrawal"),
    b: initial.b + total("SAUCE", "swap") + total("SAUCE", "withdrawal"),
  };
  const actual = g.vault
    ? await balances(g.vault, d, BigInt(mark.block))
    : null;
  const last =
    g.status === "paper"
      ? (
          await q.rows(
            "select choice from decisions where gen=$1 and status='paper' order by slot desc limit 1",
            [g.id],
          )
        )[0]
      : null;
  const paper = last?.choice.balance ?? initial;
  const inventory = actual ?? { a: BigInt(paper.a), b: BigInt(paper.b) };
  const reconciled =
    !actual || (expected.a === actual.a && expected.b === actual.b);
  const sales = total("HBAR", "sale"),
    costs = -total("HBAR", "input") - total("HBAR", "shared_cost", "service");
  return {
    mode: g.status === "paper" ? "paper" : "testnet",
    asOf: mark.timestamp,
    reconciled,
    inventory,
    settledReportSalesTinybars: sales,
    paidInputsAndRecordedCostsTinybars: costs,
    serviceMarginBeforeUnrecordedOverheadTinybars: sales - costs,
    performance:
      reconciled && g.opening_mark
        ? performance(
            initial,
            {
              a: inventory.a - total("WHBAR", "withdrawal"),
              b: inventory.b - total("SAUCE", "withdrawal"),
            },
            { a: BigInt(mark.a), b: BigInt(mark.b) },
            -total("HBAR", "fee") - total("HBAR", "shared_cost", "trading"),
            sales,
            costs,
            { a: BigInt(g.opening_mark.a), b: BigInt(g.opening_mark.b) },
          )
        : null,
    valuation:
      "pool reserve ratio; test units; paid input charged to service book once; excludes unrecorded inference, hosting and HCS costs",
  };
}

export async function bookRecovery(db: Database, g: any, hash: Hex) {
  await assertNetwork();
  const receipt = await rpc.getTransactionReceipt({ hash });
  if (
    receipt.status !== "success" ||
    receipt.to?.toLowerCase() !== g.vault.toLowerCase()
  )
    throw new Error("recovery receipt mismatch");
  const [event] = parseEventLogs({
    abi: vaultABI,
    eventName: "Recovered",
    logs: receipt.logs.filter(
      (l) => l.address.toLowerCase() === g.vault.toLowerCase(),
    ),
  });
  if (!event) throw new Error("recovery event missing");
  await db.atomic(async (q) => {
    for (const [asset, n] of [
      ["WHBAR", event.args.amountA],
      ["SAUCE", event.args.amountB],
    ] as const) {
      if (n !== 0n)
        await q.rows(
          "insert into ledger_entries(id,gen,book,entry_type,asset,amount,tx_ref) values($1,$2,'trading','withdrawal',$3,$4,$5) on conflict do nothing",
          [hash + "/" + asset, g.id, asset, (-n).toString(), hash],
        );
    }
  });
}
