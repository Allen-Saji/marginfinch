import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import {
  createPublicClient,
  createWalletClient,
  erc20Abi,
  http,
  parseAbi,
  parseEther,
  type Address,
  type Hex,
  type Abi,
} from "viem";
import { foundry } from "viem/chains";
import { database, one } from "../src/lib/db.js";
import { vaultABI } from "../src/lib/chain.js";
import { bookReceipt } from "../src/worker/engine.js";

const listener = createServer();
listener.listen(0, "127.0.0.1");
await once(listener, "listening");
const address = listener.address();
assert.ok(address && typeof address !== "string");
await new Promise<void>((resolve) => listener.close(() => resolve()));
const port = String(address.port);
const anvil = spawn(
  process.env.ANVIL_BIN ?? "anvil",
  ["--host", "127.0.0.1", "--port", port, "--silent"],
  { stdio: "ignore" },
);
const client = createPublicClient({
  chain: foundry,
  transport: http("http://127.0.0.1:" + port, { retryCount: 0 }),
});
const signer = createWalletClient({
  chain: foundry,
  transport: http("http://127.0.0.1:" + port),
});
const db = await database(process.env.FLEET_TEST_DATABASE_URL ?? "memory:");
try {
  for (let n = 0; n < 40; n++) {
    try {
      if ((await client.getChainId()) === 31337) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  const [operator, executor, treasury, guardian] = await signer.getAddresses();
  async function deploy(file: string, args: unknown[] = []) {
    const art = JSON.parse(await readFile(file, "utf8"));
    const raw = art.bytecode.object ?? art.bytecode;
    const hash = await signer.deployContract({
      account: operator,
      abi: art.abi,
      bytecode: (raw.startsWith("0x") ? raw : "0x" + raw) as Hex,
      args,
    });
    const receipt = await client.waitForTransactionReceipt({ hash });
    assert.equal(receipt.status, "success");
    assert.ok(receipt.contractAddress);
    return receipt.contractAddress;
  }
  async function write(
    to: Address,
    abi: Abi,
    name: string,
    args: unknown[],
    account = operator,
    value = 0n,
    gas?: bigint,
  ) {
    const hash = await signer.writeContract({
      address: to,
      abi,
      functionName: name,
      args,
      account,
      value,
      gas,
    });
    return client.waitForTransactionReceipt({ hash });
  }
  const tokenArtifact =
    "node_modules/canonical-weth/build/contracts/WETH9.json";
  const a = await deploy(tokenArtifact),
    b = await deploy(tokenArtifact);
  const f = await deploy(
    "node_modules/@uniswap/v2-core/build/UniswapV2Factory.json",
    [operator],
  );
  const r = await deploy(
    "node_modules/@uniswap/v2-periphery/build/UniswapV2Router02.json",
    [f, a],
  );
  const v = await deploy("contracts/out/StrategyVault.sol/StrategyVault.json", [
    operator,
    executor,
    treasury,
    guardian,
    a,
    b,
    r,
    parseEther("1"),
    parseEther("2"),
  ]);
  for (const t of [a, b]) {
    assert.equal(
      (
        await write(
          t,
          parseAbi(["function deposit() payable"]),
          "deposit",
          [],
          operator,
          parseEther("30"),
        )
      ).status,
      "success",
    );
    await write(t, erc20Abi, "approve", [r, parseEther("20")]);
  }
  const deadline = (await client.getBlock()).timestamp + 60n;
  const venue = parseAbi([
    "function addLiquidity(address,address,uint256,uint256,uint256,uint256,address,uint256) returns(uint256,uint256,uint256)",
    "function getAmountsOut(uint256,address[]) view returns(uint256[])",
  ]);
  await write(r, venue, "addLiquidity", [
    a,
    b,
    parseEther("20"),
    parseEther("20"),
    0n,
    0n,
    operator,
    deadline,
  ]);
  await write(a, erc20Abi, "transfer", [v, parseEther("5")]);
  const amounts = await client.readContract({
    address: r,
    abi: venue,
    functionName: "getAmountsOut",
    args: [parseEther("1"), [a, b]],
  });
  const swap = await write(
    v,
    vaultABI,
    "executeSwap",
    [true, parseEther("1"), amounts[1], deadline, 0n],
    executor,
  );
  assert.equal(swap.status, "success");
  await db.rows(
    "insert into generations(id,name,strategy,status,vault,ceiling) values('g','local','trend','active',$1,10)",
    [v],
  );
  await db.rows(
    "insert into decisions(id,gen,slot,status,tx_hash,nonce,choice) values('d','g',1,'pending',$1,0,'{}')",
    [swap.transactionHash],
  );
  const g = await one(db, "select * from generations where id='g'"),
    d = await one(db, "select * from decisions where id='d'");
  process.env.REPORT_PRICE_TINYBARS = "50";
  await bookReceipt(db, d, g, swap);
  await bookReceipt(db, d, g, swap);
  assert.equal((await db.rows("select * from ledger_entries")).length, 3);
  assert.equal((await db.rows("select * from reports")).length, 1);
  assert.equal(
    BigInt(
      (await one(db, "select amount from ledger_entries where asset='SAUCE'"))
        .amount,
    ),
    amounts[1],
  );
  assert.equal(
    (await write(v, vaultABI, "retire", [], guardian)).status,
    "success",
  );
  const next = await client.readContract({
    address: r,
    abi: venue,
    functionName: "getAmountsOut",
    args: [parseEther("1"), [a, b]],
  });
  const rejected = await write(
    v,
    vaultABI,
    "executeSwap",
    [true, parseEther("1"), next[1], deadline, 1n],
    executor,
    500000n,
  );
  assert.equal(rejected.status, "reverted");
  assert.equal(
    await client.readContract({
      address: v,
      abi: vaultABI,
      functionName: "nonce",
    }),
    1n,
  );
  assert.equal((await write(v, vaultABI, "recover", [])).status, "success");
  assert.equal(
    await client.readContract({
      address: b,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [treasury],
    }),
    amounts[1],
  );
  console.log(
    "Local Anvil receipts verified. Swap, repeat receipt ingestion, paid report creation, guardian retirement, old-signer revert and treasury recovery passed.",
  );
} finally {
  anvil.kill("SIGTERM");
  await db.close();
}
