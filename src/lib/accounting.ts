export type Balance = { a: bigint; b: bigint };
export function performance(
  start: Balance,
  current: Balance,
  mark: { a: bigint; b: bigint },
  fees: bigint,
  sales: bigint,
  serviceCosts: bigint,
  openingMark: Balance,
) {
  if (
    mark.a <= 0n ||
    mark.b <= 0n ||
    openingMark.a <= 0n ||
    openingMark.b <= 0n
  )
    throw new Error("invalid mark");
  // Mark is B base units per A base units. WHBAR (A) is the reporting unit.
  const equity = (v: Balance) => v.a + (v.b * mark.a) / mark.b;
  const hold = equity(start);
  const equityNow = equity(current);
  const initialEquity = start.a + (start.b * openingMark.a) / openingMark.b;
  return {
    initialEquityTinybars: initialEquity,
    tradingPnlAfterRecordedCostsTinybars: equityNow - initialEquity - fees,
    holdPnlTinybars: hold - initialEquity,
    equityTinybars: equityNow,
    holdTinybars: hold,
    excessAfterFeesTinybars: equityNow - hold - fees,
    serviceMarginTinybars: sales - serviceCosts,
  };
}
export function decideSize(
  action: string,
  bucket: number,
  cap: bigint,
  available: bigint,
) {
  if (
    !["buy", "sell", "hold"].includes(action) ||
    !Number.isInteger(bucket) ||
    bucket < 0 ||
    bucket > 3 ||
    (action === "hold") !== (bucket === 0)
  )
    throw new Error("invalid decision");
  return ((available < cap ? available : cap) * BigInt(bucket)) / 3n;
}
export function inputAllowed(spent: bigint, price: bigint, ceiling: bigint) {
  return spent >= 0n && price > 0n && spent + price <= ceiling;
}
