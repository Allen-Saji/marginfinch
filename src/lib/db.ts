import postgres from "postgres";
import { PGlite } from "@electric-sql/pglite";
import { schema } from "./schema.js";

type Param = string | number | boolean | null;
export interface Query {
  rows<T extends Record<string, any> = Record<string, any>>(
    sql: string,
    params?: Param[],
  ): Promise<T[]>;
}
export interface Database extends Query {
  atomic<T>(fn: (q: Query) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
type Pg = Pick<ReturnType<typeof postgres>, "unsafe">;
function pgQuery(client: Pg): Query {
  return {
    rows: async <T extends Record<string, any>>(
      sql: string,
      params: Param[] = [],
    ) => Array.from(await client.unsafe<T[]>(sql, params)),
  };
}
type Lite = Pick<PGlite, "query">;
function liteQuery(client: Lite): Query {
  return {
    rows: async <T extends Record<string, any>>(
      sql: string,
      params: Param[] = [],
    ) => (await client.query<T>(sql, params)).rows,
  };
}
export async function database(
  url = process.env.DATABASE_URL,
): Promise<Database> {
  if (!url)
    throw new Error(
      "DATABASE_URL required (separate worker and API need shared PostgreSQL)",
    );
  if (url === "memory:" || url.startsWith("pglite:")) {
    const client = new PGlite(url === "memory:" ? undefined : url.slice(7));
    await client.exec(schema);
    return {
      ...liteQuery(client),
      atomic: (fn) => client.transaction((tx) => fn(liteQuery(tx))),
      close: () => client.close(),
    };
  }
  const client = postgres(url, { max: 5 });
  await client.begin(async (tx) => {
    await tx.unsafe("select pg_advisory_xact_lock(96011732)");
    await tx.unsafe(schema);
  });
  return {
    ...pgQuery(client),
    atomic: async (fn) => (await client.begin((tx) => fn(pgQuery(tx)))) as any,
    close: () => client.end(),
  };
}
export async function one(q: Query, sql: string, params: Param[] = []) {
  const result = await q.rows(sql, params);
  if (!result.length) throw new Error("record unavailable");
  return result[0];
}
