import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  keccak256,
  namehash,
  toHex,
  zeroAddress,
  encodeFunctionData,
  decodeFunctionResult,
  type Address,
} from "viem";
import { normalize, packetToBytes } from "viem/ens";
import { sepolia } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { addr, keyHex, required } from "./config.js";
const profile = parseAbi([
  "function text(bytes32,string) view returns(string)",
  "function data(bytes32,string) view returns(bytes)",
]);
const registrar = parseAbi([
  "function register(string,address,address,address,uint256,uint64) returns(uint256)",
  "function getStatus(uint256) view returns(uint8)",
]);
const records = parseAbi([
  "function setText(bytes,string,string)",
  "function setData(bytes,string,bytes)",
]);
const universal = parseAbi([
  "function resolve(bytes,bytes) view returns(bytes,address)",
]);
// ERC-7930 version 1, EIP-155, chain ID 296, empty native-asset address.
export const testHBAR = "0x0001000002012800";
const client = () =>
  createPublicClient({
    chain: sepolia,
    transport: http(required("SEPOLIA_RPC_URL")),
  });
export function fullName(label: string) {
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(label))
    throw new Error("invalid generation label");
  return normalize(label + "." + required("ENS_PARENT_NAME"));
}
export async function resolveAgent(name: string) {
  const c = client(),
    dns = toHex(packetToBytes(normalize(name))),
    node = namehash(name);
  if ((await c.getChainId()) !== sepolia.id)
    throw new Error("Sepolia required");
  async function resolve(fn: "text" | "data", key: string) {
    const [response] = await c.readContract({
      address: addr("ENS_UNIVERSAL_RESOLVER"),
      abi: universal,
      functionName: "resolve",
      args: [
        dns,
        encodeFunctionData({
          abi: profile,
          functionName: fn,
          args: [node, key],
        }),
      ],
    });
    return decodeFunctionResult({
      abi: profile,
      functionName: fn,
      data: response,
    });
  }
  const [context, endpoint, preferences] = await Promise.all([
    resolve("text", "agent-context"),
    resolve("text", "agent-endpoint[web]"),
    resolve("data", "payment-preference"),
  ]);
  return { name, context, endpoint, preferences };
}
export async function publishAgent(
  label: string,
  register: boolean,
  lifecycle = "active",
) {
  const name = fullName(label),
    dns = toHex(packetToBytes(name));
  const c = client(),
    account = privateKeyToAccount(keyHex("ENS_OPERATOR_KEY"));
  if ((await c.getChainId()) !== sepolia.id)
    throw new Error("Sepolia required");
  const w = createWalletClient({
    account,
    chain: sepolia,
    transport: http(required("SEPOLIA_RPC_URL")),
  });
  const resolver = addr("ENS_GENERATION_RESOLVER"),
    registry = addr("ENS_PARENT_SUBREGISTRY");
  const endpoint = new URL("/agents/" + name, required("PUBLIC_ORIGIN")).href;
  if (!endpoint.startsWith("https://"))
    throw new Error("public endpoint requires HTTPS");
  const check = async (hash: Address | `0x${string}`) => {
    if ((await c.waitForTransactionReceipt({ hash })).status !== "success")
      throw new Error("ENS write reverted " + hash);
  };
  const status = await c.readContract({
    address: registry,
    abi: registrar,
    functionName: "getStatus",
    args: [BigInt(keccak256(toHex(label)))],
  });
  if (status === 1 || (!register && status !== 2))
    throw new Error("name not registered or reserved");
  if (register && status === 0) {
    const expiry = BigInt(Math.floor(Date.now() / 1000) + 86400 * 7);
    const { request } = await c.simulateContract({
      account,
      address: registry,
      abi: registrar,
      functionName: "register",
      args: [label, account.address, zeroAddress, resolver, 0n, expiry],
    });
    await check(await w.writeContract(request));
  }
  const context =
    "Hedera testnet strategy " +
    name +
    " (" +
    lifecycle +
    "). Discover reports and execution history at " +
    endpoint;
  if (status === 2) {
    const current = await resolveAgent(name);
    if (
      current.context === context &&
      current.endpoint === endpoint &&
      current.preferences === testHBAR
    )
      return current;
  }
  for (const [key, value] of [
    ["agent-context", context],
    ["agent-endpoint[web]", endpoint],
  ]) {
    const { request } = await c.simulateContract({
      account,
      address: resolver,
      abi: records,
      functionName: "setText",
      args: [dns, key, value],
    });
    await check(await w.writeContract(request));
  }
  const { request } = await c.simulateContract({
    account,
    address: resolver,
    abi: records,
    functionName: "setData",
    args: [dns, "payment-preference", testHBAR],
  });
  await check(await w.writeContract(request));
  const resolved = await resolveAgent(name);
  if (
    resolved.endpoint !== endpoint ||
    resolved.context !== context ||
    resolved.preferences !== testHBAR
  )
    throw new Error("ENS readback mismatch");
  return resolved;
}
