import { writeFile } from "node:fs/promises";
import { parseAbi } from "viem";
import { deployments, market, rpc } from "../dist/src/lib/chain.js";
import { capital, equity, rules } from "../dist/src/paper/rules.js";
import { retryRead } from "../dist/functions/paper/market.js";
import { paperOrder } from "../dist/functions/paper/order.js";
const end = Date.parse(process.argv[2] + "T00:00:00Z") / 1000;
if (!Number.isInteger(end) || end > Date.now() / 1000)
  throw Error("Supply a completed UTC end date, exclusive");
const start = end - 86400,
  base = "https://testnet.mirrornode.hedera.com";
const d = await retryRead(deployments),
  head = await market(d);
const token0 = await rpc.readContract({
  address: head.pair,
  abi: parseAbi(["function token0() view returns(address)"]),
  functionName: "token0",
});
const aFirst = token0.toLowerCase() === d.a.toLowerCase();
const gas = ((await rpc.getGasPrice()) * 200000n + 9999999999n) / 10000000000n;
const sync =
    "0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1",
  swap = "0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822";
const logs = [];
for (let day = start - 2 * 86400; day < end; day += 86400) {
  let next =
    "/api/v1/contracts/" +
    head.pair +
    "/results/logs?order=asc&limit=100&timestamp=gte:" +
    day +
    "&timestamp=lt:" +
    (day + 86400);
  while (next) {
    const url = new URL(next, base);
    if (url.origin !== base) throw Error("Unexpected mirror link");
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw Error("Mirror unavailable: " + r.status);
    const j = await r.json();
    logs.push(...j.logs.filter((x) => [sync, swap].includes(x.topics[0])));
    next = j.links?.next;
  }
}
logs.sort(
  (a, b) => Number(a.timestamp) - Number(b.timestamp) || a.index - b.index,
);
let cursor = 0,
  lastSwapAt = 0,
  mark = null;
const prices = [],
  records = Object.keys(rules).map((strategy) => ({
    strategy,
    cash: capital,
    units: 0n,
    fees: 0n,
    fills: 0,
    ticks: 0,
    reasons: new Map(),
    peak: capital,
    worst: 0,
    lastFill: 0,
  }));
function readTo(at) {
  while (cursor < logs.length && Number(logs[cursor].timestamp) <= at) {
    const x = logs[cursor++];
    if (x.topics[0] === swap) {
      lastSwapAt = Math.floor(Number(x.timestamp));
      continue;
    }
    if (!/^0x[\da-f]{128}$/i.test(x.data)) throw Error("Invalid reserve log");
    const first = BigInt(x.data.slice(0, 66)),
      second = BigInt("0x" + x.data.slice(66));
    const [a, b] = aFirst ? [first, second] : [second, first];
    if (!a || !b) continue;
    prices.push(Number(a) / Number(b));
    if (prices.length > 48) prices.shift();
    mark = { a: String(a), b: String(b), block: String(x.block_number) };
  }
  if (!mark || prices.length < 24)
    throw Error("Insufficient warm-up observations");
  return {
    ...mark,
    prices: [...prices],
    lastSwapAt,
    timestamp: at,
    gas: String(gas),
    pair: head.pair,
    router: d.router,
    tokenA: d.a,
    tokenB: d.b,
  };
}
function value(r, m) {
  const v = equity(r.cash, r.units, m);
  if (v > r.peak) r.peak = v;
  r.worst = Math.max(r.worst, Number(r.peak - v) / Number(r.peak));
  return v;
}
for (let at = start; at < end; at += 900) {
  const m = readTo(at);
  for (const r of records) {
    const order = await paperOrder(r.strategy, m, r.cash, r.units, r.lastFill);
    r.cash = order.cash;
    r.units = order.units;
    r.fees += order.fee;
    r.ticks++;
    r.reasons.set(order.reason, (r.reasons.get(order.reason) ?? 0) + 1);
    if (order.action !== "hold") {
      r.lastFill = m.lastSwapAt;
      r.fills++;
    }
    value(r, m);
  }
}
const final = readTo(end - 1);
const report = {
  start: new Date(start * 1000).toISOString(),
  endExclusive: new Date(end * 1000).toISOString(),
  pair: head.pair,
  gasTinybars: String(gas),
  gasSampleBlock: head.block,
  source: base + "/api/v1/contracts/" + head.pair + "/results/logs",
  results: records.map((r) => ({
    strategy: r.strategy,
    version: rules[r.strategy].version,
    decisions: r.ticks,
    fills: r.fills,
    frequentReason: [...r.reasons.entries()].sort((a, b) => b[1] - a[1])[0][0],
    netReturn: Number(value(r, final) - capital) / Number(capital),
    drawdown: r.worst,
    fees: String(r.fees),
  })),
};
console.log(JSON.stringify(report));
await writeFile(
  "evidence/paper-replay.json",
  JSON.stringify(report, null, 2) + "\n",
);
