// Publish an allowlisted view of the run. Signed transactions and payment proofs stay private.
import { existsSync } from "node:fs";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { getAddress, parseEventLogs } from "viem";
import {
  rpc,
  assertNetwork,
  deployments,
  market,
  balances,
  state,
  vaultABI,
} from "../dist/src/lib/chain.js";
import { database } from "../dist/src/lib/db.js";
import { summary } from "../dist/src/lib/summary.js";
import { json } from "../dist/src/lib/config.js";
const journal = JSON.parse(await readFile("data/testnet/run.json", "utf8"));
const api = "https://testnet.mirrornode.hedera.com/api/v1";
async function get(path) {
  const r = await fetch(api + path, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw Error("Mirror query failed: " + r.status);
  return r.json();
}
function addr(v) {
  return getAddress(v);
}
await assertNetwork();
if (journal.network !== 296 || !journal.vault)
  throw Error("Missing confirmed testnet deployment");
const d = await deployments(),
  vault = addr(journal.vault),
  s = await state(vault),
  mark = await market(d);
if (
  s.executor !== addr(journal.executor) ||
  s.operator !== addr(journal.operator) ||
  s.router !== d.router
)
  throw Error("vault binding mismatch");
const roles = {
  operator: addr(journal.operator),
  executor: s.executor,
  guardian: addr(journal.guardian),
  service: addr(journal.service),
};
const title = {
  deploy: "Vault deployment",
  "associate-vault": "Vault token associations",
  "fund-executor": "Executor gas funding",
  "fund-service": "Service account funding",
  "associate-whbar": "Treasury WHBAR association",
  "associate-sauce": "Treasury SAUCE association",
  wrap: "Wrap HBAR",
  "fund-vault": "Deposit trading capital",
  retire: "Vault retirement",
  reject: "Retired signer rejected",
  recover: "Treasury recovery",
  trade: "Strategy swap",
  commissioning: "Operator commissioning swap",
};
const logs = journal.events
  .filter((e) => e.status)
  .map((e) => ({ hash: e.hash, name: e.name }));
let decisions = [],
  payments = [],
  metrics = null;
let generations = [];
const pg = "data/testnet/fleet.pg";
if (existsSync(pg)) {
  const db = await database("pglite:" + pg);
  try {
    const [g] = await db.rows(
      "select * from generations where lower(vault)=lower($1)",
      [vault],
    );
    if (g) {
      metrics = await summary(db, g);
      generations = await db.rows(
        "select strategy,status,parent_id is not null as replacement from generations where id=$1 or parent_id=$1 or id=$2 order by created_at",
        [g.id, g.id + "-comparison"],
      );
      const entries = await db.rows(
        "select d.kind,d.status,d.tx_hash,d.choice,d.created_at,g.status as generation_status,g.strategy from decisions d join generations g on d.gen=g.id where g.id=$1 or g.parent_id=$1 or g.id=$2 order by d.created_at",
        [g.id, g.id + "-comparison"],
      );
      for (const x of entries) {
        if (
          x.tx_hash &&
          /^(confirmed|reverted)$/.test(x.status) &&
          !logs.some((y) => y.hash === x.tx_hash)
        )
          logs.push({ hash: x.tx_hash, name: x.kind });
        decisions.push({
          inputReceipt:
            x.choice?.inputTx?.replace("@", "-").replace(/\.(\d{9})$/, "-$1") ??
            null,
          kind: x.kind,
          status: x.status,
          mode: x.generation_status === "paper" ? "paper" : "testnet",
          strategy: x.strategy,
          action: x.choice?.action ?? null,
          reason: x.choice?.reason ?? null,
          model: x.choice?.model ?? null,
          hash: x.tx_hash,
          at: x.created_at,
        });
      }
      payments = await db.rows(
        "select direction,amount::text,tx_id from x402_payments where gen=$1 and status='settled' order by created_at",
        [g.id],
      );
    }
  } finally {
    await db.close();
  }
}
for (const p of payments)
  p.tx_id = p.tx_id.replace("@", "-").replace(/\.(\d{9})$/, "-$1");
const txs = await Promise.all(
  logs.map(async (e) => {
    const receipt = await rpc.getTransactionReceipt({ hash: e.hash });
    const detail = await get("/contracts/results/" + e.hash);
    const timestamp = detail.timestamp;
    const matches = await get(
      "/transactions?timestamp=" + encodeURIComponent(timestamp),
    );
    const t = matches.transactions.find((x) => x.nonce === 0 && !x.scheduled);
    if (!t || (receipt.status === "success") !== (t.result === "SUCCESS"))
      throw Error("consensus record mismatch " + e.hash);
    const [fill] = parseEventLogs({
      abi: vaultABI,
      eventName: "SwapExecuted",
      logs: receipt.logs.filter(
        (x) => x.address.toLowerCase() === vault.toLowerCase(),
      ),
    });
    return {
      key: e.name,
      title: title[e.name] ?? e.name.replaceAll("-", " "),
      hash: e.hash,
      id: t.transaction_id,
      time: timestamp,
      status: receipt.status,
      fee: String(t.charged_tx_fee),
      sender: receipt.from,
      category:
        fill || e.name === "trade"
          ? "Trade"
          : ["retire", "recover", "reject"].includes(e.name)
            ? "Control"
            : "Setup",
      fill: fill
        ? {
            aToB: fill.args.aToB,
            input: String(fill.args.amountIn),
            output: String(fill.args.amountOut),
          }
        : null,
    };
  }),
);
if (existsSync("data/testnet/input-receipt.json")) {
  const input = JSON.parse(
    await readFile("data/testnet/input-receipt.json", "utf8"),
  );
  const result = await get("/transactions/" + encodeURIComponent(input.tx_id));
  const t = result.transactions.find(
    (x) => x.result === "SUCCESS" && x.name === "CRYPTOTRANSFER" && !x.nonce,
  );
  const service = await get("/accounts/" + roles.service);
  if (
    !t ||
    input.payer !== service.account ||
    ![
      [input.payer, -Number(input.amount)],
      [input.payee, Number(input.amount)],
    ].every(
      ([id, n]) =>
        t.transfers
          .filter((x) => x.account === id)
          .reduce((a, x) => a + x.amount, 0) === n,
    )
  )
    throw Error("unverified input receipt");
  if (!payments.some((x) => x.tx_id === input.tx_id))
    payments.push({
      direction: "input",
      amount: input.amount,
      tx_id: input.tx_id,
    });
  txs.push({
    key: "paid-input",
    title: "HBAR lending report",
    hash: null,
    id: t.transaction_id,
    time: t.consensus_timestamp,
    status: "success",
    fee: String(t.charged_tx_fee),
    sender: input.payer,
    category: "Research",
    fill: null,
    sponsored: true,
    cost: input.amount,
  });
}
if (existsSync("data/testnet/hold-audit.json")) {
  const audit = JSON.parse(
    await readFile("data/testnet/hold-audit.json", "utf8"),
  );
  const message = await get("/topics/" + audit.topic.entity + "/messages/1");
  const payload = JSON.parse(
    Buffer.from(message.message, "base64").toString("utf8"),
  );
  const decision = decisions.find(
    (d) =>
      d.mode === "testnet" &&
      d.action === payload.action &&
      new Date(d.at).toISOString() === payload.decisionAt,
  );
  if (!decision || addr(payload.vault) !== vault)
    throw Error("HCS decision mismatch");
  for (const [step, name, label] of [
    [audit.topic, "CONSENSUSCREATETOPIC", "Decision audit topic created"],
    [audit.message, "CONSENSUSSUBMITMESSAGE", "Funded hold published to HCS"],
  ]) {
    const detail = await get("/transactions/" + step.tx);
    const t = detail.transactions.find(
      (x) =>
        x.name === name &&
        x.result === "SUCCESS" &&
        x.entity_id === audit.topic.entity &&
        !x.nonce,
    );
    if (
      !t ||
      (step === audit.message &&
        t.consensus_timestamp !== message.consensus_timestamp)
    )
      throw Error("HCS receipt mismatch");
    txs.push({
      key: name,
      title: label,
      hash: null,
      id: t.transaction_id,
      time: t.consensus_timestamp,
      status: "success",
      fee: String(t.charged_tx_fee),
      sender: t.transaction_id.split("-")[0],
      category: "Audit",
      fill: null,
    });
  }
  decision.auditReceipt = audit.message.tx;
}
if (existsSync("data/testnet/service-activation.id")) {
  const id = (await readFile("data/testnet/service-activation.id", "utf8"))
    .trim()
    .replace("@", "-")
    .replace(/\.(\d{9})$/, "-$1");
  const r = await get("/transactions/" + id);
  const t = r.transactions.find((x) => x.result === "SUCCESS" && !x.nonce);
  if (t)
    txs.push({
      key: "activate-service",
      title: "Service signing key activation",
      hash: null,
      id: t.transaction_id,
      time: t.consensus_timestamp,
      status: "success",
      fee: String(t.charged_tx_fee),
      sender: t.transaction_id.split("-")[0],
      category: "Setup",
      fill: null,
    });
}
if (existsSync("data/testnet/observed-decision.json")) {
  const v = JSON.parse(
    await readFile("data/testnet/observed-decision.json", "utf8"),
  );
  if (!payments.some((p) => p.tx_id === v.inputReceipt))
    throw Error("missing decision input evidence");
  decisions.push({
    kind: v.kind,
    status: v.status,
    mode: v.mode,
    strategy: v.strategy,
    reason: v.reason.replace(/[\u2013\u2014]/g, "-"),
    executionNote:
      v.status === "blocked" &&
      v.position?.whbarTinybars === "0" &&
      v.position?.sauceBaseUnits === "0"
        ? "Vault held zero WHBAR and zero SAUCE. The inventory check prevented submission."
        : null,
    action: v.action,
    model: v.model,
    at: v.at,
    inputReceipt: v.inputReceipt,
    block: v.block,
  });
}
const accounts = await get("/accounts/" + roles.operator);
let incoming = await get(
  "/transactions?account.id=" +
    encodeURIComponent(accounts.account) +
    "&type=credit&limit=100",
);
const credits = incoming.transactions.filter(
  (t) =>
    t.result === "SUCCESS" &&
    t.name === "CRYPTOTRANSFER" &&
    !t.nonce &&
    !txs.some((x) => x.id === t.transaction_id) &&
    t.transfers.some((x) => x.account === accounts.account && x.amount > 0),
);
for (const t of credits) {
  txs.push({
    key: "funding",
    title:
      t.transaction_id === journal.faucet?.id
        ? "Testnet faucet deposit"
        : "Operator funding",
    hash: null,
    id: t.transaction_id,
    time: t.consensus_timestamp,
    status: "success",
    fee: String(t.charged_tx_fee),
    sender: t.transaction_id.split("-")[0],
    category: "Funding",
    fill: null,
    credit: String(
      t.transfers
        .filter((x) => x.account === accounts.account)
        .reduce((a, x) => a + x.amount, 0),
    ),
  });
}
txs.sort((a, b) => a.time.localeCompare(b.time));
const out = {
  network: "Hedera testnet",
  chainId: 296,
  asOf: new Date().toISOString(),
  vault,
  roles,
  operatorId: accounts.account,
  state: s.retired ? "Retired" : s.paused ? "Paused" : "Active",
  pair: mark.pair,
  accountBalance: String(accounts.balance.balance),
  inventory: await balances(vault, d, BigInt(mark.block)),
  metrics,
  generations,
  decisions: decisions.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
  payments,
  rows: txs,
};
await mkdir("evidence", { recursive: true });
await writeFile("evidence/hedera-testnet.tmp", json(out) + "\n");
await rename("evidence/hedera-testnet.tmp", "evidence/hedera-testnet.json");
console.log(
  "Verified",
  txs.length,
  "network receipts;",
  out.state,
  "vault;",
  decisions.length,
  "decisions.",
);
