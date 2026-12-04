import { database } from "../lib/db.js";
import { tick } from "./engine.js";
import { setTimeout as wait } from "node:timers/promises";
const db = await database();
let done = false;
process.once("SIGTERM", () => {
  done = true;
});
process.once("SIGINT", () => {
  done = true;
});
try {
  do {
    try {
      await tick(db);
    } catch {
      console.error(
        "Tick did not finish. Inspect pending decisions and settlement records.",
      );
      if (process.argv.includes("--once")) process.exitCode = 1;
    }
    if (!done && !process.argv.includes("--once")) await wait(5000);
  } while (!done && !process.argv.includes("--once"));
} finally {
  await db.close();
}
