export type Row = {
  key: string;
  title: string;
  hash: string | null;
  id: string;
  time: string;
  status: string;
  fee: string;
  sender: string;
  category: string;
  fill: { aToB: boolean; input: string; output: string } | null;
  credit?: string;
  sponsored?: boolean;
  cost?: string;
};
export type Decision = {
  kind: string;
  mode: string;
  strategy: string;
  reason: string | null;
  action: string | null;
  status: string;
  at: string;
  model?: string | null;
  executionNote?: string | null;
  auditReceipt?: string;
  inputReceipt?: string;
};
type Performance = {
  tradingPnlAfterRecordedCostsTinybars: string;
  holdPnlTinybars: string;
  excessAfterFeesTinybars: string;
};
export type Evidence = {
  generations: { strategy: string; status: string; replacement: boolean }[];
  network: string;
  chainId: number;
  asOf: string;
  vault: string;
  state: string;
  operatorId: string;
  roles: Record<string, string>;
  inventory: { a: string; b: string };
  accountBalance: string;
  rows: Row[];
  decisions: Decision[];
  payments: { direction: string; amount: string; tx_id: string }[];
  metrics: {
    performance: Performance | null;
    serviceMarginBeforeUnrecordedOverheadTinybars: string;
  } | null;
};
export const explorer = "https://hashscan.io/testnet";
export function amount(raw: string | bigint, decimals = 8, places = 4) {
  const n = BigInt(raw),
    v = n < 0n ? -n : n,
    s = 10n ** BigInt(decimals);
  const frac = (v % s)
    .toString()
    .padStart(decimals, "0")
    .slice(0, places)
    .replace(/0+$/, "");
  return (
    (n < 0n ? "-" : "") +
    (v / s).toLocaleString("en-US") +
    (frac ? "." + frac : "")
  );
}
export const clock = (n: string) =>
  new Date(Number(n) * 1000).toISOString().slice(11, 19);
export const compact = (s: string) => s.slice(0, 7) + "..." + s.slice(-5);
export const date = (d: string) =>
  new Date(d).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

export const lastFunded = (run: Evidence) =>
  [...run.decisions]
    .reverse()
    .find((d) => d.mode === "testnet" && d.model && d.kind === "trade");
export const roleTitle = (role: string) =>
  role.charAt(0).toUpperCase() + role.slice(1);
export const strategyName = (s: string) =>
  s === "trend"
    ? "Trend following"
    : s === "reversion"
      ? "Mean reversion"
      : roleTitle(s);
export const receiptPath = (id: string) =>
  "/receipts?receipt=" + encodeURIComponent(id);
export const transactionURL = (id: string) =>
  explorer + "/transaction/" + encodeURIComponent(id);
