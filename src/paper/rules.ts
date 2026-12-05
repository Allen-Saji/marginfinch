export const capital = 10_000_000_000n; // 100 WHBAR, eight decimals
export const rules = {
  trend: {
    name: "Trend following",
    version: "trend-1",
    description:
      "Buy strength on a 3/12-observation moving-average crossover. Sell when the crossover reverses.",
  },
  reversion: {
    name: "Mean reversion",
    version: "reversion-1",
    description:
      "Buy a dip of at least 1% below the recent mean. Sell when price returns to its mean.",
  },
} as const;
export type Strategy = keyof typeof rules;
export const modelName = "3-neighbor return filter v1";
export const isStrategy = (s: string): s is Strategy => Object.hasOwn(rules, s);
export type Observation = {
  a: string;
  b: string;
  block: string;
  timestamp: number;
  prices: number[];
  lastSwapAt: number;
  gas: string;
  pair: string;
  router: string;
  tokenA: string;
  tokenB: string;
};
const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;
export function signal(
  strategy: Strategy,
  m: Observation,
): { action: "buy" | "sell" | "hold"; reason: string; edge?: number } {
  const p = m.prices,
    n = p.length;
  const hold = (reason: string) => ({ action: "hold" as const, reason });
  if (n < 24) return hold("Fewer than 24 verified reserve observations.");
  if (m.timestamp - m.lastSwapAt > 21600)
    return hold("No observed swap in the last six hours.");
  if (BigInt(m.a) < capital * 10n)
    return hold("Pool liquidity is below the strategy minimum.");
  const current = p[n - 1],
    slow = mean(p.slice(-12)),
    fast = mean(p.slice(-3));
  const priorSlow = mean(p.slice(-13, -1)),
    priorFast = mean(p.slice(-4, -1));
  let candidate: "buy" | "sell" | undefined;
  if (strategy === "trend") {
    if (priorFast <= priorSlow && fast > slow) candidate = "buy";
    if (priorFast >= priorSlow && fast < slow) candidate = "sell";
  } else {
    if (current <= slow * 0.99) candidate = "buy";
    else if (current >= slow) candidate = "sell";
  }
  if (!candidate)
    return hold(
      strategy === "trend"
        ? "No 3/12 moving-average crossover."
        : "Price is inside the reversion band.",
    );
  // Compare the current 1- and 4-observation moves with earlier moves whose next return is already known.
  const features = (i: number) => [p[i] / p[i - 1] - 1, p[i] / p[i - 4] - 1];
  const [a, b] = features(n - 1);
  const neighbors = [];
  for (let i = 4; i < n - 1; i++) {
    const [x, y] = features(i);
    neighbors.push({
      distance: (a - x) ** 2 + (b - y) ** 2,
      forward: p[i + 1] / p[i] - 1,
    });
  }
  neighbors.sort((l, r) => l.distance - r.distance);
  const estimate = mean(neighbors.slice(0, 3).map((x) => x.forward));
  if (
    (candidate === "buy" && estimate <= 0) ||
    (candidate === "sell" && estimate >= 0)
  )
    return hold("Rule signal did not pass the historical return filter.");
  const edge =
    strategy === "reversion" && candidate === "buy"
      ? slow / current - 1
      : Math.abs(estimate);
  return {
    action: candidate,
    reason:
      (strategy === "trend"
        ? "Moving-average crossover"
        : "Reversion band signal") + " passed the return filter.",
    edge,
  };
}
export function equity(
  cash: bigint,
  units: bigint,
  m: Pick<Observation, "a" | "b">,
) {
  return cash + (units * BigInt(m.a)) / BigInt(m.b);
}
