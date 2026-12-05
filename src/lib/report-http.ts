import { createHash, randomBytes } from "node:crypto";
import { type Database } from "./db.js";
import { terms, feeSponsor, wire, sell } from "./payments.js";
import { json } from "./config.js";

function reply(
  status: number,
  data: unknown,
  headers: Record<string, string> = {},
) {
  return new Response(json(data), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });
}

export async function reportResponse(
  db: Database,
  id: string,
  origin: string | undefined,
  headers: Headers,
) {
  const [r] = await db.rows(
    "select r.*,g.service_account from reports r join generations g on g.id=r.gen where r.id=$1",
    [id],
  );
  if (!r) return reply(404, { error: "unknown report" });
  if (!origin) throw new Error("Missing report origin");
  const url = new URL("/reports/" + r.id, origin).href;
  const header = headers.get("payment-signature");
  if (typeof header !== "string") {
    const challenge = {
      x402Version: 2,
      resource: {
        url,
        description: r.preview,
        mimeType: "application/json",
      },
      accepts: [terms(r.service_account, String(r.price), await feeSponsor())],
    };
    const token = randomBytes(32).toString("hex");
    return reply(402, challenge, {
      "payment-required": wire(challenge),
      "x-report-token": token,
      "set-cookie":
        "fleet_report_token=" +
        token +
        "; Path=/reports/" +
        r.id +
        "; Secure; HttpOnly; SameSite=Strict",
    });
  }
  const token =
    headers.get("x-report-token") ??
    headers
      .get("cookie")
      ?.match(/(?:^|; *)fleet_report_token=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (typeof token !== "string")
    return reply(400, {
      error: "preserve the private x-report-token from the payment challenge",
    });
  const delivered = await sell(db, r, header, url, token);
  if (!delivered)
    return reply(
      202,
      { status: "settlement pending; retry with the same payment" },
      { "retry-after": "3" },
    );
  const p = await db.rows(
    "select tx_id from x402_payments where report_id=$1 and entitlement_hash=$2 and status='settled' limit 1",
    [r.id, createHash("sha256").update(token).digest("hex")],
  );
  return reply(200, r.content, {
    "payment-response": wire({
      success: true,
      network: "hedera:testnet",
      transaction: p[0].tx_id,
    }),
  });
}
