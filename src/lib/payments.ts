import { createHash } from "node:crypto";
import {
  ExactHederaScheme,
  PrivateKey,
  createClientHederaSigner,
  inspectHederaTransaction,
} from "@x402/hedera";
import {
  accountId,
  facilitator,
  hbar,
  json,
  mirror,
  natural,
  readJSON,
  request,
  required,
} from "./config.js";
import { one, type Database } from "./db.js";
import { inputAllowed } from "./accounting.js";

export const wire = (obj: unknown) => Buffer.from(json(obj)).toString("base64");
export function unpack(value: string) {
  if (!value || value.length > 32000) throw new Error("invalid payment header");
  return JSON.parse(Buffer.from(value, "base64").toString("utf8"));
}
let sponsorCache: { id: string; expires: number } | undefined;
export async function feeSponsor(): Promise<string> {
  if (sponsorCache && sponsorCache.expires > Date.now()) return sponsorCache.id;
  const supported = await readJSON(facilitator + "/supported");
  const kind = supported.kinds.find(
    (v: any) =>
      v.network === "hedera:testnet" &&
      v.scheme === "exact" &&
      v.x402Version === 2,
  );
  const id = accountId(kind?.extra?.feePayer ?? "");
  if (!supported.signers?.["hedera:*"]?.includes(id))
    throw new Error("fee sponsor mismatch");
  sponsorCache = { id, expires: Date.now() + 60000 };
  return id;
}
export function terms(payTo: string, price: string, feePayer: string) {
  return {
    scheme: "exact",
    network: "hedera:testnet" as const,
    asset: hbar,
    amount: natural(price, "price").toString(),
    payTo: accountId(payTo),
    maxTimeoutSeconds: 120,
    extra: { feePayer: accountId(feePayer) },
  };
}
type Terms = ReturnType<typeof terms>;
export function inspectProof(bytes: string, t: Terms) {
  const tx = inspectHederaTransaction(bytes);
  const amount = BigInt(t.amount);
  const debit = tx.hbarTransfers.find((x) => BigInt(x.amount) === -amount);
  const credit = tx.hbarTransfers.find(
    (x) => x.accountId === t.payTo && BigInt(x.amount) === amount,
  );
  if (
    !debit ||
    !credit ||
    debit.accountId === t.payTo ||
    debit.accountId === t.extra.feePayer ||
    tx.hbarTransfers.length !== 2 ||
    Object.keys(tx.tokenTransfers).length ||
    tx.hasNonTransferOperations ||
    tx.transactionIdAccountId !== t.extra.feePayer
  )
    throw new Error("payment transfer mismatch");
  return {
    id: tx.transactionId,
    payer: debit.accountId,
    hash: createHash("sha256")
      .update(Buffer.from(bytes, "base64"))
      .digest("hex"),
  };
}
export function mirrorId(id: string) {
  if (!/^0\.0\.\d+@\d+\.\d{1,9}$/.test(id))
    throw new Error("invalid payment transaction id");
  const [account, ts] = id.split("@");
  const [s, n] = ts.split(".");
  return account + "-" + s + "-" + n.padStart(9, "0");
}
function posted(obj: unknown) {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: json(obj),
  };
}
export async function reconcilePayment(db: Database, id: string) {
  const p = await one(db, "select * from x402_payments where tx_id=$1", [id]);
  if (p.status === "settled") return true;
  const response = await request(mirror + "/transactions/" + mirrorId(id));
  if (response.status === 404) return false;
  if (!response.ok) throw new Error("mirror temporarily unavailable");
  const records = (await response.json()).transactions as any[];
  const tx = records.find(
    (x) =>
      x.result === "SUCCESS" &&
      x.name === "CRYPTOTRANSFER" &&
      !x.nonce &&
      !x.scheduled,
  );
  if (!tx) {
    const terminal = records.some(
      (x) =>
        !x.nonce &&
        !x.scheduled &&
        x.name === "CRYPTOTRANSFER" &&
        x.result &&
        !["SUCCESS", "DUPLICATE_TRANSACTION", "UNKNOWN"].includes(x.result),
    );
    if (terminal)
      await db.rows(
        "update x402_payments set status='failed' where tx_id=$1 and status='pending'",
        [id],
      );
    return false;
  }
  // Only the separately identified sponsor bears fees. Require exact customer and merchant deltas.
  function amountFor(account: string) {
    return tx.transfers
      .filter((x: any) => x.account === account)
      .reduce((sum: bigint, x: any) => {
        if (!Number.isSafeInteger(x.amount))
          throw new Error("unsafe mirror amount");
        return sum + BigInt(x.amount);
      }, 0n);
  }
  if (
    amountFor(p.payer) !== -BigInt(p.amount) ||
    amountFor(p.payee) !== BigInt(p.amount)
  )
    return false;
  await db.atomic(async (q) => {
    await q.rows("update x402_payments set status='settled' where tx_id=$1", [
      id,
    ]);
    const sale = p.direction === "sale";
    await q.rows(
      "insert into ledger_entries(id,gen,book,entry_type,asset,amount,tx_ref,fee_payer) values($1,$2,'service',$3,'HBAR',$4,$5,$6) on conflict do nothing",
      [
        "payment:" + id,
        p.gen,
        p.direction,
        (BigInt(p.amount) * (sale ? 1n : -1n)).toString(),
        id,
        id.split("@")[0],
      ],
    );
  });
  return true;
}
export async function sell(
  db: Database,
  report: any,
  signature: string,
  resource: string,
  buyerToken: string,
) {
  if (!/^[a-f0-9]{64}$/.test(buyerToken))
    throw new Error("invalid private retrieval token");
  const entitlement = createHash("sha256").update(buyerToken).digest("hex");
  const proof = unpack(signature);
  if (proof.x402Version !== 2 || typeof proof.payload?.transaction !== "string")
    throw new Error("invalid proof");
  const hash = createHash("sha256")
    .update(Buffer.from(proof.payload.transaction, "base64"))
    .digest("hex");
  const cached = (
    await db.rows("select * from x402_payments where proof_hash=$1", [hash])
  )[0];
  if (cached) {
    if (
      cached.report_id !== report.id ||
      cached.direction !== "sale" ||
      cached.entitlement_hash !== entitlement
    )
      throw new Error("proof already bound");
    if (await reconcilePayment(db, cached.tx_id)) return true;
    // Retry only the exact previously verified signed transaction. Never re-sign for the buyer.
    const retry = await db.rows(
      "update x402_payments set attempted_at=now() where tx_id=$1 and status='pending' and attempted_at < now()-interval '20 seconds' returning tx_id",
      [cached.tx_id],
    );
    if (retry.length) {
      const termsAgain = terms(
        cached.payee,
        String(cached.amount),
        cached.tx_id.split("@")[0],
      );
      const body = {
        x402Version: 2,
        paymentPayload: proof,
        paymentRequirements: termsAgain,
      };
      await readJSON(facilitator + "/settle", posted(body));
      return reconcilePayment(db, cached.tx_id);
    }
    return false;
  }
  const t = terms(
    report.service_account,
    String(report.price),
    await feeSponsor(),
  );
  const checked = inspectProof(proof.payload.transaction, t);
  if (proof.resource?.url && proof.resource.url !== resource)
    throw new Error("wrong resource");
  // Server derives every payment requirement from the stored report.
  const body = {
    x402Version: 2,
    paymentPayload: proof,
    paymentRequirements: t,
  };
  const verified = await readJSON(facilitator + "/verify", posted(body));
  if (verified.isValid !== true) throw new Error("payment signature rejected");
  const result = await db.rows(
    `insert into x402_payments(tx_id,proof_hash,gen,report_id,entitlement_hash,direction,payer,payee,amount,status)
    values($1,$2,$3,$4,$8,'sale',$5,$6,$7,'pending') on conflict do nothing returning tx_id`,
    [
      checked.id,
      hash,
      report.gen,
      report.id,
      checked.payer,
      t.payTo,
      t.amount,
      entitlement,
    ],
  );
  if (!result.length) {
    const existing = await one(
      db,
      "select report_id, proof_hash,entitlement_hash from x402_payments where tx_id=$1",
      [checked.id],
    );
    if (
      existing.report_id !== report.id ||
      existing.proof_hash !== hash ||
      existing.entitlement_hash !== entitlement
    )
      throw new Error("conflicting payment");
  } else {
    await readJSON(facilitator + "/settle", posted(body));
  }
  return reconcilePayment(db, checked.id);
}
export class BudgetExceeded extends Error {}
export async function buyInput(db: Database, gen: any, decision: string) {
  const inputURL = new URL(required("INPUT_URL"));
  if (inputURL.protocol !== "https:")
    throw new Error("input endpoint must use TLS");
  const [outstanding] = await db.rows(
    "select tx_id,delivery,payee from x402_payments where gen=$1 and direction='input' and status<>'failed' and consumed_by is null",
    [gen.id],
  );
  if (outstanding) {
    if (
      outstanding.delivery?.url !== inputURL.href ||
      outstanding.payee !== accountId(required("INPUT_PAYEE"))
    )
      throw new Error("outstanding input configuration changed");
    return deliverInput(db, outstanding.tx_id, decision, outstanding.delivery);
  }
  const challenge = await request(inputURL.href);
  if (challenge.status !== 402)
    throw new Error("paid input did not issue a challenge");
  const offer = unpack(challenge.headers.get("payment-required") ?? "");
  if (offer.resource?.url && offer.resource.url !== inputURL.href)
    throw new Error("input resource mismatch");
  const payee = accountId(required("INPUT_PAYEE"));
  if (payee === gen.service_account) throw new Error("self payment");
  const feePayer = await feeSponsor();
  const accepted = offer.accepts?.find(
    (x: any) =>
      x.scheme === "exact" &&
      x.network === "hedera:testnet" &&
      x.asset === hbar &&
      x.payTo === payee &&
      x.extra?.feePayer === feePayer &&
      (!x.extra.assetTransferMethod ||
        x.extra.assetTransferMethod === "cryptoTransfer"),
  );
  if (
    !accepted ||
    !Number.isInteger(accepted.maxTimeoutSeconds) ||
    accepted.maxTimeoutSeconds < 1 ||
    accepted.maxTimeoutSeconds > 300
  )
    throw new Error("unapproved input terms");
  const price = natural(accepted.amount, "input price");
  if (price > natural(required("INPUT_MAX_TINYBARS"), "input limit"))
    throw new Error("input above approved price");
  const signer = createClientHederaSigner(
    accountId(gen.service_account),
    PrivateKey.fromStringECDSA(required("OPERATING_KEY")),
    { network: "hedera:testnet" },
  );
  const signed = await new ExactHederaScheme(signer).createPaymentPayload(
    2,
    accepted,
  );
  const payload = {
    x402Version: 2,
    resource: offer.resource,
    accepted,
    payload: signed.payload,
  };
  const tx = inspectProof(
    String(signed.payload.transaction),
    terms(payee, accepted.amount, feePayer),
  );
  if (tx.payer !== gen.service_account) throw new Error("input payer mismatch");
  const delivery = {
    url: inputURL.href,
    signature: wire(payload),
    token: challenge.headers.get("x-report-token"),
  };
  await db.atomic(async (q) => {
    const g = await one(
      q,
      "select status,ceiling from generations where id=$1 for update",
      [gen.id],
    );
    if (g.status !== "active") throw new Error("inactive generation");
    const spent = await one(
      q,
      "select coalesce(sum(amount),0)::text as total from x402_payments where gen=$1 and direction='input' and status<>'failed'",
      [gen.id],
    );
    if (!inputAllowed(BigInt(spent.total), price, BigInt(g.ceiling)))
      throw new BudgetExceeded("input budget exhausted");
    await q.rows(
      `insert into x402_payments(tx_id,proof_hash,gen,decision_id,direction,payer,payee,amount,delivery,status)
      values($1,$2,$3,$4,'input',$5,$6,$7,$8,'pending')`,
      [
        tx.id,
        tx.hash,
        gen.id,
        decision,
        tx.payer,
        payee,
        price.toString(),
        json(delivery),
      ],
    );
  });
  return deliverInput(db, tx.id, decision, delivery);
}
async function deliverInput(
  db: Database,
  txId: string,
  decision: string,
  delivery: { url: string; signature: string; token: string | null },
) {
  const headers: Record<string, string> = {
    "payment-signature": delivery.signature,
  };
  if (delivery.token) headers["x-report-token"] = delivery.token;
  let paid = await request(delivery.url, { headers });
  for (let attempt = 0; attempt < 4 && paid.status === 202; attempt++) {
    await paid.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, 1200));
    paid = await request(delivery.url, { headers });
  }
  if (paid.status !== 200) {
    await reconcilePayment(db, txId);
    throw new Error("input delivery unresolved");
  }
  const input = await limitedText(paid, 8192);
  let settled = false;
  for (let attempt = 0; attempt < 5 && !settled; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 1200));
    settled = await reconcilePayment(db, txId);
  }
  if (!settled) throw new Error("input settlement pending reconciliation");
  const claimed = await db.rows(
    "update x402_payments set delivery=null,consumed_by=$2 where tx_id=$1 and status='settled' and consumed_by is null returning tx_id",
    [txId, decision],
  );
  if (!claimed.length) throw new Error("input already consumed");
  return { input, txId };
}
export async function limitedText(res: Response, limit: number) {
  const reader = res.body?.getReader();
  if (!reader) throw new Error("empty response");
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      throw new Error("response too large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
