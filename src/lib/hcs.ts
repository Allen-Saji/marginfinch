import {
  Client,
  PrivateKey,
  TopicMessageSubmitTransaction,
} from "@hiero-ledger/sdk";
import { createHash } from "node:crypto";
import { accountId, json, required } from "./config.js";
import type { Database } from "./db.js";
export async function audit(db: Database, id: string) {
  if (!process.env.HCS_TOPIC_ID) return;
  const [d] = await db.rows(
    "select id,gen,status,choice,tx_hash,hcs_seq from decisions where id=$1",
    [id],
  );
  if (!d || d.hcs_seq || ["pending", "started"].includes(d.status)) return;
  const digest = createHash("sha256")
    .update(json([d.id, d.status, d.choice, d.tx_hash]))
    .digest("hex");
  const client = Client.forTestnet();
  try {
    client.setOperator(
      accountId(required("HCS_PAYER_ID")),
      PrivateKey.fromStringECDSA(required("HCS_PAYER_KEY")),
    );
    let tx = new TopicMessageSubmitTransaction()
      .setTopicId(required("HCS_TOPIC_ID"))
      .setMessage(json({ v: 1, id: d.id, digest, tx: d.tx_hash }));
    if (process.env.HCS_SUBMIT_KEY)
      tx = await tx
        .freezeWith(client)
        .sign(PrivateKey.fromStringECDSA(process.env.HCS_SUBMIT_KEY));
    const receipt = await (await tx.execute(client)).getReceipt(client);
    await db.rows(
      "update decisions set hcs_seq=$2,audit_error=null where id=$1",
      [id, String(receipt.topicSequenceNumber)],
    );
  } catch {
    await db.rows(
      "update decisions set audit_error='publication unresolved' where id=$1",
      [id],
    );
  } finally {
    client.close();
  }
}
