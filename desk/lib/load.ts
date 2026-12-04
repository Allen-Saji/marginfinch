import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import snapshot from "../../evidence/hedera-testnet.json";
import type { Evidence } from "./evidence";

export async function loadRun(): Promise<Evidence> {
  const file = "evidence/hedera-testnet.json";
  for (const path of [resolve(file), resolve("..", file)]) {
    try {
      return JSON.parse(await readFile(path, "utf8")) as Evidence;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return snapshot as unknown as Evidence;
}
