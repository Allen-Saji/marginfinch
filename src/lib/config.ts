import { getAddress, type Address, type Hex } from "viem";
export function required(key: string) {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(key + " is required");
  return value;
}
export function natural(value: unknown, name: string): bigint {
  if (typeof value !== "string" || !/^[1-9][0-9]{0,30}$/.test(value))
    throw new Error("invalid " + name);
  return BigInt(value);
}
export function addr(key: string): Address {
  return getAddress(required(key));
}
export function keyHex(key: string): Hex {
  const v = required(key);
  if (!/^0x[0-9a-fA-F]{64}$/.test(v)) throw new Error("invalid " + key);
  return v as Hex;
}
export const facilitator = "https://api.testnet.blocky402.com";
export const mirror = "https://testnet.mirrornode.hedera.com/api/v1";
export const hbar = "0.0.0";
export const json = (v: unknown) =>
  JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
export async function request(url: string, init: RequestInit = {}) {
  return fetch(url, {
    ...init,
    redirect: "error",
    signal: init.signal ?? AbortSignal.timeout(15000),
  });
}
export async function readJSON(url: string, init?: RequestInit) {
  const r = await request(url, init);
  if (!r.ok)
    throw new Error(
      "upstream HTTP " + r.status + " at " + new URL(url).hostname,
    );
  return r.json();
}
export function accountId(v: string) {
  if (!/^0\.0\.(0|[1-9][0-9]{0,17})$/.test(v))
    throw new Error("expected Hedera entity ID");
  return v;
}
