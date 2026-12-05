import { parseAbi, type Address } from "viem";
import { deployments, market, rpc } from "../../src/lib/chain.js";
import type { Observation } from "../../src/paper/rules.js";
const base = "https://testnet.mirrornode.hedera.com";
const sync =
  "0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1";
const swap =
  "0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822";
const abi = parseAbi([
  "function token0() view returns(address)",
  "function getAmountsOut(uint256,address[]) view returns(uint256[])",
]);
export async function retryRead<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (e) {
    if (
      !/HTTP 50[0234]|fetch failed|timeout|timed out|Mirror history unavailable/i.test(
        e instanceof Error ? e.message : "",
      )
    )
      throw e;
    await new Promise((resolve) => setTimeout(resolve, 450));
    return read();
  }
}
export async function sample(): Promise<Observation> {
  const d = await retryRead(deployments),
    mark = await market(d),
    block = BigInt(mark.block);
  const [first, gasPrice] = await Promise.all([
    rpc.readContract({
      address: mark.pair,
      abi,
      functionName: "token0",
      blockNumber: block,
    }),
    rpc.getGasPrice(),
  ]);
  let url: string | null =
    "/api/v1/contracts/" + mark.pair + "/results/logs?limit=100&order=desc";
  let lastSwapAt = 0;
  const points: number[] = [];
  const aFirst = first.toLowerCase() === d.a.toLowerCase();
  for (let page = 0; page < 6 && url && points.length < 48; page++) {
    const next: URL = new URL(url, base);
    if (next.origin !== base) throw Error("Invalid mirror origin");
    const r: Response = await fetch(next, {
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) throw Error("Mirror history unavailable");
    const data: {
      logs: {
        block_number: number;
        topics: string[];
        timestamp: string;
        data: string;
      }[];
      links: { next: string | null };
    } = await r.json();
    for (const log of data.logs) {
      if (BigInt(log.block_number) > block) continue;
      if (log.topics[0] === swap && !lastSwapAt)
        lastSwapAt = Math.floor(Number(log.timestamp));
      if (
        log.topics[0] !== sync ||
        points.length >= 48 ||
        !/^0x[\da-f]{128}$/i.test(log.data)
      )
        continue;
      const left = Number(BigInt(log.data.slice(0, 66))),
        right = Number(BigInt("0x" + log.data.slice(66)));
      if (left > 0 && right > 0)
        points.push(aFirst ? left / right : right / left);
    }
    url = data.links?.next ?? null;
  }
  return {
    ...mark,
    prices: points.reverse(),
    lastSwapAt,
    gas: ((gasPrice * 200000n + 9999999999n) / 10000000000n).toString(),
    router: d.router,
    tokenA: d.a,
    tokenB: d.b,
  };
}
export async function sizeQuote(m: Observation, buy: boolean, value: bigint) {
  const path = (buy ? [m.tokenA, m.tokenB] : [m.tokenB, m.tokenA]) as Address[];
  return (
    await rpc.readContract({
      address: m.router as Address,
      abi,
      functionName: "getAmountsOut",
      args: [value, path],
      blockNumber: BigInt(m.block),
    })
  )[1];
}
