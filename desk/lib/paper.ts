export const paperApi =
  "https://br-withered-frog-bcyve5zv-paper.compute.c-16.us-east-1.aws.neon.tech";
export const managedAuth =
  "https://ep-delicate-fog-bc9bj8o6.neonauth.c-16.us-east-1.aws.neon.tech/neondb/auth";
export const sessionName = "__Secure-neon-auth.session_token";
export type PaperAgent = {
  strategy: "trend" | "reversion";
  version: string;
  startedAt: string;
  scheduled: boolean;
  cash: string;
  units: string;
  fees: string;
  initial: string;
  equity: string;
  observations: number;
  fills: number;
  drawdown: number;
  days: number;
  average: number | null;
  history: {
    action: string;
    reason: string;
    observed_at: string;
    block: string;
    amount_in: string;
    amount_out: string;
    gas: string;
    version: string;
    market: { observations: number; gasAllowance: string; pair: string };
  }[];
};
export type Catalog = {
  agents: PaperAgent[];
  model: string;
  rules: Record<string, { description: string; name: string; version: string }>;
  adoption: { strategy: string; active: number }[];
};
export const nameOf = (strategy: string) =>
  strategy === "trend" ? "Trend following" : "Mean reversion";
export const percent = (fraction: number) => (fraction * 100).toFixed(2) + "%";
export const whbar = (raw: string) => Number(BigInt(raw)) / 1e8;
export const utc = (date: string) =>
  new Date(date).toISOString().slice(0, 16).replace("T", " ") + " UTC";
