import { readFile } from "node:fs/promises";
import { parseAbi, formatUnits } from "viem";
import { database } from "../dist/src/lib/db.js";
import {
  assertNetwork,
  balances,
  deployments,
  market,
  rpc,
} from "../dist/src/lib/chain.js";

const destination = await database(process.env.DATABASE_URL);
const source = await database(process.env.SOURCE_DATABASE_URL);
try {
  const checkpoint = JSON.parse(
    await readFile(new URL("../evidence/hedera-testnet.json", import.meta.url)),
  );
  const [g] = await source.rows(
    "select id,name,strategy,status,vault,executor,service_account,ceiling from generations where lower(vault)=lower($1)",
    [checkpoint.vault],
  );
  const [d] = await source.rows(
    "select id,slot,status,kind,created_at,choice->>'action' as action from decisions where gen=$1 and status='hold' and kind='trade' order by created_at desc limit 1",
    [g.id],
  );
  const [existing] = await destination.rows(
    "select id from reports where decision_id=$1",
    [d.id],
  );
  if (existing) {
    console.log(existing.id);
  } else {
    await assertNetwork();
    const assets = await deployments();
    const mark = await market(assets);
    const blockNumber = BigInt(mark.block);
    const holdings = await balances(g.vault, assets, blockNumber);
    const abi = parseAbi([
      "function getAmountsOut(uint256,address[]) view returns(uint256[])",
    ]);
    const quote = async (amount, path) =>
      (
        await rpc.readContract({
          address: assets.router,
          abi,
          functionName: "getAmountsOut",
          args: [amount, path],
          blockNumber,
        })
      )[1];
    const quotes = [];
    for (const amount of [1000000n, 5000000n, 10000000n]) {
      const out = await quote(amount, [assets.a, assets.b]);
      const back = await quote(out, [assets.b, assets.a]);
      quotes.push({
        whbarIn: formatUnits(amount, assets.decimalsA),
        sauceQuoted: formatUnits(out, assets.decimalsB),
        reverseWhbarQuoted: formatUnits(back, assets.decimalsA),
        roundTripDifferenceWhbar: formatUnits(amount - back, assets.decimalsA),
      });
    }
    const content = {
      title: "What does a small WHBAR order buy on SaucerSwap V1?",
      network: "Hedera testnet",
      block: mark.block,
      observedAt: new Date(mark.timestamp * 1000).toISOString(),
      pair: mark.pair,
      router: assets.router,
      reserves: {
        whbar: formatUnits(BigInt(mark.a), assets.decimalsA),
        sauce: formatUnits(BigInt(mark.b), assets.decimalsB),
      },
      quotes,
      methodology:
        "Both directions use getAmountsOut at the same block. The reverse quote holds reserves constant. Results exclude gas and describe quoted prices. No swaps were sent.",
      holdings: {
        vault: g.vault,
        whbar: formatUnits(holdings.a, assets.decimalsA),
        sauce: formatUnits(holdings.b, assets.decimalsB),
      },
      priorDecision: {
        action: d.action,
        at: new Date(d.created_at).toISOString(),
      },
    };
    const id = "whbar-sauce-" + mark.block;
    await destination.atomic(async (q) => {
      await q.rows(
        "insert into generations(id,name,strategy,status,vault,executor,service_account,ceiling) values($1,$2,$3,$4,$5,$6,$7,$8) on conflict(id) do nothing",
        [
          g.id,
          g.name,
          g.strategy,
          g.status,
          g.vault,
          g.executor,
          g.service_account,
          String(g.ceiling),
        ],
      );
      await q.rows(
        "insert into decisions(id,gen,slot,status,kind,created_at,choice) values($1,$2,$3,$4,$5,$6,$7) on conflict(id) do nothing",
        [
          d.id,
          g.id,
          String(d.slot),
          d.status,
          d.kind,
          new Date(d.created_at).toISOString(),
          JSON.stringify({ action: d.action }),
        ],
      );
      await q.rows(
        "insert into reports(id,gen,decision_id,preview,content,price) values($1,$2,$3,$4,$5,$6)",
        [
          id,
          g.id,
          d.id,
          "Three WHBAR/SAUCE size quotes, reverse quotes and vault inventory at Hedera testnet block " +
            mark.block,
          JSON.stringify(content),
          "200000",
        ],
      );
    });
    console.log(id);
  }
} finally {
  await source.close();
  await destination.close();
}
