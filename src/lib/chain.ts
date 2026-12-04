import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  getAddress,
  erc20Abi,
  encodeFunctionData,
  keccak256,
  type Address,
  type Hex,
} from "viem";
import { hederaTestnet } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { readFile } from "node:fs/promises";
import {
  accountId,
  keyHex,
  mirror,
  natural,
  readJSON,
  required,
} from "./config.js";

export const vaultABI = parseAbi([
  "error Inactive()",
  "error InvalidOrder()",
  "error Unauthorized()",
  "function operator() view returns(address)",
  "function executor() view returns(address)",
  "function treasury() view returns(address)",
  "function router() view returns(address)",
  "function tokenA() view returns(address)",
  "function tokenB() view returns(address)",
  "function nonce() view returns(uint256)",
  "function capA() view returns(uint256)",
  "function capB() view returns(uint256)",
  "function retired() view returns(bool)",
  "function paused() view returns(bool)",
  "function retire()",
  "function setPaused(bool)",
  "function recover()",
  "function associateTokens()",
  "function executeSwap(bool,uint256,uint256,uint256,uint256) returns(uint256)",
  "event Recovered(uint256 amountA,uint256 amountB)",
  "event SwapExecuted(uint256 indexed orderNonce,bool aToB,uint256 amountIn,uint256 amountOut)",
]);
const routerABI = parseAbi([
  "function getAmountsOut(uint256,address[]) view returns(uint256[])",
]);
const factoryABI = parseAbi([
  "function getPair(address,address) view returns(address)",
]);
const pairABI = parseAbi([
  "function token0() view returns(address)",
  "function getReserves() view returns(uint112,uint112,uint32)",
]);
export const chain = hederaTestnet;
const transport = () =>
  http(process.env.HEDERA_RPC_URL || chain.rpcUrls.default.http[0], {
    timeout: 10000,
    retryCount: 1,
  });
export const rpc = createPublicClient({ chain, transport: transport() });
export function wallet(key: string) {
  return createWalletClient({
    chain,
    account: privateKeyToAccount(keyHex(key)),
    transport: transport(),
  });
}
export async function assertNetwork() {
  if ((await rpc.getChainId()) !== 296)
    throw new Error("Hedera testnet required");
}
export async function deployments() {
  const [r, f] = await Promise.all(
    ["0.0.19264", "0.0.9959"].map((id) =>
      readJSON(mirror + "/contracts/" + id),
    ),
  );
  const token = (id: number) =>
    getAddress("0x" + id.toString(16).padStart(40, "0"));
  const a = token(15058),
    b = token(1183558);
  const [decimalsA, decimalsB] = await Promise.all(
    [a, b].map((address) =>
      rpc.readContract({ address, abi: erc20Abi, functionName: "decimals" }),
    ),
  );
  if (decimalsA !== 8)
    throw new Error("WHBAR precision unsupported by accounting");
  return {
    router: getAddress(r.evm_address),
    factory: getAddress(f.evm_address),
    a,
    b,
    decimalsA,
    decimalsB,
  };
}
type Deployments = Awaited<ReturnType<typeof deployments>>;
export async function market(d: Deployments, historicalBlock?: bigint) {
  const block = await rpc.getBlock(
    historicalBlock === undefined ? {} : { blockNumber: historicalBlock },
  );
  if (
    block.number === null ||
    (historicalBlock === undefined &&
      Math.abs(Date.now() / 1000 - Number(block.timestamp)) > 120)
  )
    throw new Error("stale network head");
  const pair = await rpc.readContract({
    address: d.factory,
    abi: factoryABI,
    functionName: "getPair",
    args: [d.a, d.b],
    blockNumber: block.number,
  });
  if (BigInt(pair) === 0n) throw new Error("testnet pair does not exist");
  const [token0, [r0, r1]] = await Promise.all([
    rpc.readContract({
      address: pair,
      abi: pairABI,
      functionName: "token0",
      blockNumber: block.number,
    }),
    rpc.readContract({
      address: pair,
      abi: pairABI,
      functionName: "getReserves",
      blockNumber: block.number,
    }),
  ]);
  if (!r0 || !r1) throw new Error("empty pool");
  const [a, b] =
    token0.toLowerCase() === d.a.toLowerCase() ? [r0, r1] : [r1, r0];
  return {
    pair,
    block: block.number.toString(),
    timestamp: Number(block.timestamp),
    a: a.toString(),
    b: b.toString(),
  };
}
export async function balances(
  vault: Address,
  d: Deployments,
  blockNumber?: bigint,
) {
  const [a, b] = await Promise.all(
    [d.a, d.b].map((address) =>
      rpc.readContract({
        address,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [vault],
        blockNumber,
      }),
    ),
  );
  return { a, b };
}
export async function state(address: Address) {
  const read = <
    T extends
      | "retired"
      | "paused"
      | "capA"
      | "capB"
      | "nonce"
      | "operator"
      | "executor"
      | "tokenA"
      | "tokenB"
      | "router",
  >(
    functionName: T,
  ) => rpc.readContract({ address, abi: vaultABI, functionName } as any);
  const [retired, paused, capA, capB, nonce, operator, executor, a, b, router] =
    await Promise.all(
      (
        [
          "retired",
          "paused",
          "capA",
          "capB",
          "nonce",
          "operator",
          "executor",
          "tokenA",
          "tokenB",
          "router",
        ] as const
      ).map(read),
    );
  return {
    retired: Boolean(retired),
    paused: Boolean(paused),
    capA: BigInt(capA as bigint),
    capB: BigInt(capB as bigint),
    nonce: BigInt(nonce as bigint),
    operator: getAddress(String(operator)),
    executor: getAddress(String(executor)),
    a: getAddress(String(a)),
    b: getAddress(String(b)),
    router: getAddress(String(router)),
  };
}
export async function quote(
  router: Address,
  input: Address,
  output: Address,
  amount: bigint,
) {
  const result = await rpc.readContract({
    address: router,
    abi: routerABI,
    functionName: "getAmountsOut",
    args: [amount, [input, output]],
  });
  if (result.length !== 2 || result[0] !== amount || result[1] < 1n)
    throw new Error("unusable executable quote");
  return result[1];
}
export async function prepare(
  vault: Address,
  data: Hex,
  key: string,
  gas?: bigint,
) {
  await assertNetwork();
  const signer = wallet(key);
  const tx = await signer.prepareTransactionRequest({
    account: signer.account,
    to: vault,
    data,
    gas,
  });
  const raw = await signer.signTransaction(tx);
  return { raw, hash: keccak256(raw) };
}
export async function administrative(
  vault: Address,
  method: "retire" | "recover" | "associateTokens" | "pause" | "resume",
) {
  const data =
    method === "pause" || method === "resume"
      ? encodeFunctionData({
          abi: vaultABI,
          functionName: "setPaused",
          args: [method === "pause"],
        })
      : encodeFunctionData({ abi: vaultABI, functionName: method });
  const tx = await prepare(vault, data, "HEDERA_OPERATOR_KEY");
  const hash = await rpc.sendRawTransaction({ serializedTransaction: tx.raw });
  const receipt = await rpc.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success")
    throw new Error(method + " reverted " + hash);
  return hash;
}
export async function deploy() {
  await assertNetwork();
  const d = await deployments();
  await market(d);
  const w = wallet("HEDERA_OPERATOR_KEY");
  const artifact = JSON.parse(
    await readFile(
      "contracts/out/StrategyVault.sol/StrategyVault.json",
      "utf8",
    ),
  );
  const hash = await w.deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode.object,
    args: [
      w.account.address,
      getAddress(required("EXECUTOR_ADDRESS")),
      getAddress(required("TREASURY_ADDRESS")),
      getAddress(required("GUARDIAN_ADDRESS")),
      d.a,
      d.b,
      d.router,
      natural(required("CAP_A"), "CAP_A"),
      natural(required("CAP_B"), "CAP_B"),
    ],
  });
  const receipt = await rpc.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success" || !receipt.contractAddress)
    throw new Error("deployment failed " + hash);
  return { hash, vault: receipt.contractAddress };
}
export function serviceAccount() {
  return accountId(required("OPERATING_ACCOUNT_ID"));
}
