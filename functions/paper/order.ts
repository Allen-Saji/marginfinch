import {
  signal,
  equity,
  type Strategy,
  type Observation,
} from "../../src/paper/rules.js";
import { sizeQuote } from "./market.js";
export async function paperOrder(
  strategy: Strategy,
  m: Observation,
  cash: bigint,
  units: bigint,
  lastFill: number | null,
) {
  let { action, reason, edge } = signal(strategy, m);
  let amount = 0n,
    output = 0n,
    fee = 0n;
  if (action !== "hold") {
    const buy = action === "buy",
      available = buy ? cash : units;
    const gas = BigInt(m.gas),
      size = available / 10n;
    if (!size || cash < gas || (buy && cash < size + gas)) {
      action = "hold";
      reason = "Available paper balance does not cover this order and gas.";
    } else if (lastFill === m.lastSwapAt) {
      action = "hold";
      reason = "This pool observation already produced a fill.";
    } else {
      const out = await sizeQuote(m, buy, size);
      const traded = buy ? size : equity(0n, size, m),
        received = buy ? equity(0n, out, m) : out;
      if (
        !out ||
        Number(traded) * (edge ?? 0) <= Number(traded - received + gas)
      ) {
        action = "hold";
        reason =
          "Estimated edge does not cover the router quote and modeled gas.";
      } else {
        amount = size;
        output = out;
        fee = gas;
        cash += (buy ? -size : out) - gas;
        units += buy ? out : -size;
      }
    }
  }

  return { cash, units, action, reason, amount, output, fee };
}
