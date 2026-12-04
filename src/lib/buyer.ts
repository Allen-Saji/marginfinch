import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import {
  ExactHederaScheme,
  createClientHederaSigner,
  PrivateKey,
} from "@x402/hedera";
import {
  feeSponsor,
  inspectProof,
  terms,
  unpack,
  wire,
  limitedText,
} from "./payments.js";
import { accountId, hbar, natural, required, request, json } from "./config.js";

// The buyer keeps one signed proof and one retrieval secret per immutable report.
// The exclusive create happens before the paid request, including on first use.
export async function buyReport(resource: string) {
  const url = new URL(resource);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hash ||
    url.search
  )
    throw new Error("expected HTTPS report URL");
  const payer = accountId(required("BUYER_ACCOUNT_ID")),
    payee = accountId(required("REPORT_PAYEE"));
  const max = natural(required("BUYER_MAX_TINYBARS"), "buyer limit");
  if (payer === payee) throw new Error("self purchase");
  const dir = process.env.BUYER_RECEIPTS_DIR ?? "data/buyer";
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const file = join(
    dir,
    createHash("sha256")
      .update(json([url.href, payer, payee]))
      .digest("hex") + ".json",
  );
  let saved: { signature: string; token: string; amount: string; tx: string };
  try {
    saved = JSON.parse(await readFile(file, "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    const response = await request(url.href);
    if (response.status !== 402) throw new Error("no payment challenge");
    const challenge = unpack(response.headers.get("payment-required") ?? "");
    if (challenge.resource?.url !== url.href)
      throw new Error("unexpected report resource");
    const fee = await feeSponsor();
    const offer = challenge.accepts?.find(
      (x: any) =>
        x.asset === hbar &&
        x.network === "hedera:testnet" &&
        x.scheme === "exact" &&
        x.payTo === payee &&
        x.extra?.feePayer === fee &&
        (!x.extra.assetTransferMethod ||
          x.extra.assetTransferMethod === "cryptoTransfer"),
    );
    if (!offer || natural(offer.amount, "report price") > max)
      throw new Error("unapproved report terms");
    const signer = createClientHederaSigner(
      payer,
      PrivateKey.fromStringECDSA(required("BUYER_KEY")),
      { network: "hedera:testnet" },
    );
    const signed = await new ExactHederaScheme(signer).createPaymentPayload(
      2,
      offer,
    );
    const proof = inspectProof(
      String(signed.payload.transaction),
      terms(payee, offer.amount, fee),
    );
    if (proof.payer !== payer) throw new Error("incorrect report payer");
    saved = {
      signature: wire({
        x402Version: 2,
        resource: challenge.resource,
        accepted: offer,
        payload: signed.payload,
      }),
      token: randomBytes(32).toString("hex"),
      tx: proof.id,
      amount: offer.amount,
    };
    await writeFile(file, json(saved), { flag: "wx", mode: 0o600 });
  }
  if (natural(saved.amount, "saved amount") > max)
    throw new Error("saved price exceeds limit");
  const response = await request(url.href, {
    headers: {
      "payment-signature": saved.signature,
      "x-report-token": saved.token,
    },
  });
  if (response.status === 202) return { status: "pending", tx: saved.tx };
  if (!response.ok)
    throw new Error("report delivery unresolved; retry the same purchase");
  const settlement = unpack(response.headers.get("payment-response") ?? "");
  if (
    !settlement.success ||
    settlement.transaction !== saved.tx ||
    settlement.network !== "hedera:testnet"
  )
    throw new Error("receipt mismatch");
  return {
    status: "delivered",
    tx: saved.tx,
    report: JSON.parse(await limitedText(response, 65536)),
  };
}
