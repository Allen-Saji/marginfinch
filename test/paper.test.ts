import { test } from "node:test";
import assert from "node:assert/strict";
import {
  capital,
  equity,
  signal,
  type Observation,
} from "../src/paper/rules.js";
import { paperOrder } from "../functions/paper/order.js";
const prices = Array.from(
  { length: 38 },
  (_, i) => [1, 0.8, 0.75, 1, 1.1][i % 5],
);
const m: Observation = {
  a: (capital * 20n).toString(),
  b: capital.toString(),
  block: "1",
  timestamp: 100000,
  prices,
  lastSwapAt: 99999,
  gas: "1",
  pair: "",
  router: "",
  tokenA: "",
  tokenB: "",
};
test("mean reversion distinguishes a recurring dip from a trend crossover", () => {
  assert.equal(signal("reversion", m).action, "buy");
  assert.equal(signal("trend", m).action, "hold");
  assert.equal(
    signal("reversion", { ...m, prices: Array(32).fill(1) }).action,
    "hold",
  );
});
test("incomplete history, stale swaps and shallow reserves prevent opening risk", () => {
  for (const invalid of [
    { ...m, prices: prices.slice(0, 23) },
    { ...m, lastSwapAt: 1 },
    { ...m, a: "10" },
  ])
    assert.equal(signal("reversion", invalid).action, "hold");
});
test("a duplicate fill or unaffordable gas keeps the paper portfolio intact", async () => {
  for (const [snapshot, last] of [
    [m, m.lastSwapAt],
    [{ ...m, gas: (capital + 1n).toString() }, null],
  ] as const) {
    const result = await paperOrder("reversion", snapshot, capital, 0n, last);
    assert.equal(result.action, "hold");
    assert.equal(result.cash, capital);
    assert.equal(result.units, 0n);
    assert.equal(result.fee, 0n);
  }
  assert.equal(equity(20n, 3n, m), 80n);
});
