import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { pathToFileURL } from "node:url";
import { json } from "./lib/config.js";
import { database, type Database } from "./lib/db.js";
import { reportResponse } from "./lib/report-http.js";
import { summary } from "./lib/summary.js";
import { resolveAgent } from "./lib/ens.js";

function send(
  res: ServerResponse,
  status: number,
  data: unknown,
  headers: Record<string, string> = {},
) {
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers,
  });
  res.end(json(data));
}
export function makeServer(db: Database) {
  let active = 0;
  const server = createServer(
    { maxHeaderSize: 32768, requestTimeout: 20000, headersTimeout: 12000 },
    async (req: IncomingMessage, res: ServerResponse) => {
      if (active >= 16)
        return send(
          res,
          429,
          { error: "busy; retry later" },
          { "retry-after": "3" },
        );
      active++;
      try {
        if (req.method !== "GET")
          return send(res, 405, { error: "read only" }, { allow: "GET" });
        const path = new URL(req.url ?? "/", "http://localhost").pathname;
        if (path === "/health") {
          await db.rows("select 1");
          return send(res, 200, { status: "ready" });
        }
        if (path === "/agents") {
          return send(
            res,
            200,
            await db.rows(
              "select id,parent_id,name,strategy,status,vault from generations order by created_at",
            ),
          );
        }
        const parts = path.split("/").filter(Boolean);
        if (parts.length === 2 && parts[0] === "agents") {
          const [g] = await db.rows("select * from generations where name=$1", [
            parts[1],
          ]);
          if (!g) return send(res, 404, { error: "unknown generation" });
          const reports = await db.rows(
            "select id,preview,price,created_at from reports where gen=$1 order by created_at desc limit 30",
            [g.id],
          );
          const decisions = await db.rows(
            "select id,status,kind,tx_hash,hcs_seq,created_at from decisions where gen=$1 order by created_at desc limit 30",
            [g.id],
          );
          return send(res, 200, {
            generation: g,
            reports,
            decisions,
            performancePath: "/performance/" + g.name,
            ledgerPath: "/ledger/" + g.name,
          });
        }
        if (parts.length === 2 && parts[0] === "ledger") {
          const [g] = await db.rows(
            "select id from generations where name=$1",
            [parts[1]],
          );
          if (!g) return send(res, 404, { error: "unknown generation" });
          const entries = await db.rows(
            "select book,entry_type,asset,amount,tx_ref,fee_payer,created_at from ledger_entries where gen=$1 order by created_at desc limit 200",
            [g.id],
          );
          const payments = await db.rows(
            "select direction,payer,payee,amount,tx_id,status from x402_payments where gen=$1 and status='settled' order by created_at desc limit 200",
            [g.id],
          );
          return send(res, 200, {
            network: "Hedera testnet",
            entries,
            payments: payments.map((p) => ({
              ...p,
              explorer: "https://hashscan.io/testnet/transaction/" + p.tx_id,
            })),
          });
        }
        if (
          parts.length === 2 &&
          (parts[0] === "performance" || parts[0] === "discovery")
        ) {
          const [g] = await db.rows("select * from generations where name=$1", [
            parts[1],
          ]);
          if (!g) return send(res, 404, { error: "unknown generation" });
          return send(
            res,
            200,
            parts[0] === "performance"
              ? await summary(db, g)
              : await resolveAgent(g.name),
          );
        }
        if (parts.length === 2 && parts[0] === "reports") {
          const headers = new Headers();
          for (const key of ["payment-signature", "x-report-token", "cookie"]) {
            const value = req.headers[key];
            if (typeof value === "string") headers.set(key, value);
          }
          const response = await reportResponse(
            db,
            parts[1],
            process.env.PUBLIC_ORIGIN,
            headers,
          );
          res.writeHead(response.status, Object.fromEntries(response.headers));
          res.end(await response.text());
          return;
        }
        return send(res, 404, { error: "unknown resource" });
      } catch {
        // Never log signed payment headers, keys, model prompts or RPC request bodies.
        send(res, 503, { error: "request could not be verified or completed" });
      } finally {
        active--;
      }
    },
  );
  server.maxHeadersCount = 48;
  server.maxRequestsPerSocket = 100;
  return server;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const db = await database(),
    server = makeServer(db);
  server.listen(
    Number(process.env.PORT ?? 3000),
    process.env.BIND_ADDRESS ?? "127.0.0.1",
  );
  process.once("SIGTERM", () => server.close(() => void db.close()));
}
