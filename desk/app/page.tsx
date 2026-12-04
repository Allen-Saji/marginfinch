import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import snapshot from "../../evidence/hedera-testnet.json";
import Desk, { type Evidence } from "./desk";

export const dynamic = "force-dynamic";

export default async function Page() {
  const filename = "evidence/hedera-testnet.json";
  for (const path of [resolve(filename), resolve("..", filename)]) {
    try {
      const run = JSON.parse(await readFile(path, "utf8")) as Evidence;
      return <Desk run={run} />;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return <Desk run={snapshot as unknown as Evidence} />;
}
