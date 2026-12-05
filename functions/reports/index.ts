import postgres from "postgres";
import type { Database, Query } from "../../src/lib/db.js";
import { reportResponse } from "../../src/lib/report-http.js";

const client = postgres(process.env.DATABASE_URL!, { max: 3, prepare: false });
function query(sql: Pick<typeof client, "unsafe">): Query {
  return {
    rows: async (statement, args = []) =>
      Array.from(await sql.unsafe(statement, args)) as any,
  };
}
const db: Database = {
  ...query(client),
  atomic: async (fn) => (await client.begin((tx) => fn(query(tx)))) as any,
  close: () => client.end(),
};
export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const headers = {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    };
    const error = (status: number, message: string) =>
      Response.json({ error: message }, { status, headers });
    if (request.method !== "GET") return error(405, "GET required");
    try {
      if (url.pathname === "/" || url.pathname === "/reports") {
        const reports = await db.rows(
          "select id,preview,price::text as price_tinybars from reports order by created_at desc limit 25",
        );
        return Response.json(
          {
            network: "hedera:testnet",
            reports: reports.map((r) => ({
              ...r,
              url: url.origin + "/reports/" + r.id,
            })),
          },
          { headers },
        );
      }
      if (url.pathname === "/sales") {
        const summary = await db.rows(
          "select count(*)::text as count, coalesce(sum(amount),0)::text as tinybars from x402_payments where direction='sale' and status='settled'",
        );
        const recent = await db.rows(
          "select tx_id from x402_payments where direction='sale' and status='settled' order by created_at desc limit 10",
        );
        return Response.json(
          {
            ...summary[0],
            recent: recent.map((r) =>
              r.tx_id.replace("@", "-").replace(/\.(\d+)$/, "-$1"),
            ),
          },
          { headers },
        );
      }
      const match = /^\/reports\/([a-z0-9-]{1,120})$/.exec(url.pathname);
      if (!match) return error(404, "Unknown resource");
      return await reportResponse(db, match[1], url.origin, request.headers);
    } catch {
      return error(503, "Request could not be verified or completed");
    }
  },
};
