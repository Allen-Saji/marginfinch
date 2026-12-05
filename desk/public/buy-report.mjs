// src/lib/buyer.ts
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash as createHash2, randomBytes } from "node:crypto";
import { join } from "node:path";
import {
  ExactHederaScheme as ExactHederaScheme2,
  createClientHederaSigner as createClientHederaSigner2,
  PrivateKey as PrivateKey2
} from "@x402/hedera";

// src/lib/payments.ts
import { createHash } from "node:crypto";
import {
  ExactHederaScheme,
  PrivateKey,
  createClientHederaSigner,
  inspectHederaTransaction
} from "@x402/hedera";

// src/lib/config.ts
import { getAddress } from "viem";
function required(key) {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(key + " is required");
  return value;
}
function natural(value, name) {
  if (typeof value !== "string" || !/^[1-9][0-9]{0,30}$/.test(value))
    throw new Error("invalid " + name);
  return BigInt(value);
}
var facilitator = "https://api.testnet.blocky402.com";
var hbar = "0.0.0";
var json = (v) => JSON.stringify(v, (_, x) => typeof x === "bigint" ? x.toString() : x);
async function request(url2, init = {}) {
  return fetch(url2, {
    ...init,
    redirect: "error",
    signal: init.signal ?? AbortSignal.timeout(15e3)
  });
}
async function readJSON(url2, init) {
  const r = await request(url2, init);
  if (!r.ok)
    throw new Error(
      "upstream HTTP " + r.status + " at " + new URL(url2).hostname
    );
  return r.json();
}
function accountId(v) {
  if (!/^0\.0\.(0|[1-9][0-9]{0,17})$/.test(v))
    throw new Error("expected Hedera entity ID");
  return v;
}

// src/lib/db.ts
import postgres from "postgres";
import { PGlite } from "@electric-sql/pglite";

// src/lib/payments.ts
var wire = (obj) => Buffer.from(json(obj)).toString("base64");
function unpack(value) {
  if (!value || value.length > 32e3) throw new Error("invalid payment header");
  return JSON.parse(Buffer.from(value, "base64").toString("utf8"));
}
var sponsorCache;
async function feeSponsor() {
  if (sponsorCache && sponsorCache.expires > Date.now()) return sponsorCache.id;
  const supported = await readJSON(facilitator + "/supported");
  const kind = supported.kinds.find(
    (v) => v.network === "hedera:testnet" && v.scheme === "exact" && v.x402Version === 2
  );
  const id = accountId(kind?.extra?.feePayer ?? "");
  if (!supported.signers?.["hedera:*"]?.includes(id))
    throw new Error("fee sponsor mismatch");
  sponsorCache = { id, expires: Date.now() + 6e4 };
  return id;
}
function terms(payTo, price, feePayer) {
  return {
    scheme: "exact",
    network: "hedera:testnet",
    asset: hbar,
    amount: natural(price, "price").toString(),
    payTo: accountId(payTo),
    maxTimeoutSeconds: 120,
    extra: { feePayer: accountId(feePayer) }
  };
}
function inspectProof(bytes, t) {
  const tx = inspectHederaTransaction(bytes);
  const amount = BigInt(t.amount);
  const debit = tx.hbarTransfers.find((x) => BigInt(x.amount) === -amount);
  const credit = tx.hbarTransfers.find(
    (x) => x.accountId === t.payTo && BigInt(x.amount) === amount
  );
  if (!debit || !credit || debit.accountId === t.payTo || debit.accountId === t.extra.feePayer || tx.hbarTransfers.length !== 2 || Object.keys(tx.tokenTransfers).length || tx.hasNonTransferOperations || tx.transactionIdAccountId !== t.extra.feePayer)
    throw new Error("payment transfer mismatch");
  return {
    id: tx.transactionId,
    payer: debit.accountId,
    hash: createHash("sha256").update(Buffer.from(bytes, "base64")).digest("hex")
  };
}
async function limitedText(res, limit) {
  const reader = res.body?.getReader();
  if (!reader) throw new Error("empty response");
  const chunks = [];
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

// src/lib/buyer.ts
async function buyReport(resource) {
  const url2 = new URL(resource);
  if (url2.protocol !== "https:" || url2.username || url2.password || url2.hash || url2.search)
    throw new Error("expected HTTPS report URL");
  const payer = accountId(required("BUYER_ACCOUNT_ID")), payee = accountId(required("REPORT_PAYEE"));
  const max = natural(required("BUYER_MAX_TINYBARS"), "buyer limit");
  if (payer === payee) throw new Error("self purchase");
  const dir = process.env.BUYER_RECEIPTS_DIR ?? "data/buyer";
  await mkdir(dir, { recursive: true, mode: 448 });
  const file = join(
    dir,
    createHash2("sha256").update(json([url2.href, payer, payee])).digest("hex") + ".json"
  );
  let saved;
  try {
    saved = JSON.parse(await readFile(file, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    const response2 = await request(url2.href);
    if (response2.status !== 402) throw new Error("no payment challenge");
    const challenge = unpack(response2.headers.get("payment-required") ?? "");
    if (challenge.resource?.url !== url2.href)
      throw new Error("unexpected report resource");
    const fee = await feeSponsor();
    const offer = challenge.accepts?.find(
      (x) => x.asset === hbar && x.network === "hedera:testnet" && x.scheme === "exact" && x.payTo === payee && x.extra?.feePayer === fee && (!x.extra.assetTransferMethod || x.extra.assetTransferMethod === "cryptoTransfer")
    );
    if (!offer || natural(offer.amount, "report price") > max)
      throw new Error("unapproved report terms");
    const signer = createClientHederaSigner2(
      payer,
      PrivateKey2.fromStringECDSA(required("BUYER_KEY")),
      { network: "hedera:testnet" }
    );
    const signed = await new ExactHederaScheme2(signer).createPaymentPayload(
      2,
      offer
    );
    const proof = inspectProof(
      String(signed.payload.transaction),
      terms(payee, offer.amount, fee)
    );
    if (proof.payer !== payer) throw new Error("incorrect report payer");
    saved = {
      signature: wire({
        x402Version: 2,
        resource: challenge.resource,
        accepted: offer,
        payload: signed.payload
      }),
      token: randomBytes(32).toString("hex"),
      tx: proof.id,
      amount: offer.amount
    };
    await writeFile(file, json(saved), { flag: "wx", mode: 384 });
  }
  if (natural(saved.amount, "saved amount") > max)
    throw new Error("saved price exceeds limit");
  const response = await request(url2.href, {
    headers: {
      "payment-signature": saved.signature,
      "x-report-token": saved.token
    }
  });
  if (response.status === 202) return { status: "pending", tx: saved.tx };
  if (!response.ok)
    throw new Error("report delivery unresolved; retry the same purchase");
  const settlement = unpack(response.headers.get("payment-response") ?? "");
  if (!settlement.success || settlement.transaction !== saved.tx || settlement.network !== "hedera:testnet")
    throw new Error("receipt mismatch");
  return {
    status: "delivered",
    tx: saved.tx,
    report: JSON.parse(await limitedText(response, 65536))
  };
}

// scripts/buy-public-report.mjs
var url = "https://br-withered-frog-bcyve5zv-reports.compute.c-16.us-east-1.aws.neon.tech/reports/whbar-sauce-43947162";
process.env.REPORT_PAYEE = "0.0.11732154";
process.env.BUYER_MAX_TINYBARS = "200000";
if (process.argv.includes("--terms")) {
  const response = await fetch(url, { redirect: "error" });
  if (response.status !== 402) throw new Error("Checkout unavailable");
  console.log(JSON.stringify(await response.json(), null, 2));
} else try {
  console.log(JSON.stringify(await buyReport(url), null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message.replace(/(?:0x)?[0-9a-f]{64,}/gi, "[redacted]") : "Purchase failed");
  process.exitCode = 1;
}
