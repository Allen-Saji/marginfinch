import { paperOrder } from "./order.js";
import postgres from "postgres";
import {
  capital,
  equity,
  rules,
  type Observation,
  type Strategy,
} from "../../src/paper/rules.js";
import { sample } from "./market.js";
export const sql = postgres(process.env.DATABASE_URL!, {
  max: 6,
  prepare: false,
  connect_timeout: 10,
  idle_timeout: 15,
});
const asText = (n: bigint) => n.toString();
export async function getSample() {
  const slot = Math.floor(Date.now() / 300000);
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(86711001)`;
    const [cached] =
      await tx`select snapshot from paper_samples where slot=${slot}`;
    if (cached) return cached.snapshot as Observation;
    const m = await sample();
    await tx`insert into paper_samples(slot,snapshot) values(${slot},${tx.json(m)})`;
    return m;
  });
}
export async function initDesk(owner: string) {
  await sql`insert into paper_agents(owner,strategy) values(${owner},'trend'),(${owner},'reversion') on conflict do nothing`;
}
export async function evaluate(
  owner: string,
  strategy: Strategy,
  m: Observation,
  scheduled = false,
) {
  const slot = Math.floor(m.timestamp / 300);
  await sql.begin(async (tx) => {
    const [agent] =
      await tx`select * from paper_agents where owner=${owner} and strategy=${strategy} for update`;
    if (!agent || (scheduled && !agent.scheduled)) return;
    const [prior] =
      await tx`select slot from paper_ticks where owner=${owner} and strategy=${strategy} order by slot desc limit 1`;
    if (prior && Number(prior.slot) >= slot) return;
    if (Math.abs(Date.now() / 1000 - m.timestamp) > 360)
      throw Error("Expired market snapshot");
    const [lastFill] =
      await tx`select market->>'lastSwapAt' as stamp from paper_ticks where owner=${owner} and strategy=${strategy} and action<>'hold' order by slot desc limit 1`;
    const { cash, units, action, reason, amount, output, fee } =
      await paperOrder(
        strategy,
        m,
        BigInt(agent.cash),
        BigInt(agent.units),
        lastFill ? Number(lastFill.stamp) : null,
      );
    const value = equity(cash, units, m);
    await tx`insert into paper_ticks(owner,strategy,slot,observed_at,block,version,action,reason,amount_in,amount_out,gas,equity,market) values(${owner},${strategy},${slot},to_timestamp(${m.timestamp}),${m.block},${rules[strategy].version},${action},${reason},${asText(amount)},${asText(output)},${asText(fee)},${asText(value)},${tx.json({ a: m.a, b: m.b, lastSwapAt: m.lastSwapAt, observations: m.prices.length, gasAllowance: m.gas, pair: m.pair })})`;
    await tx`update paper_agents set cash=${asText(cash)},units=${asText(units)},fees=fees+${asText(fee)} where owner=${owner} and strategy=${strategy}`;
  });
}
export async function desk(owner: string) {
  const agents =
    await sql`select * from paper_agents where owner=${owner} order by strategy desc`;
  return Promise.all(
    agents.map(async (a) => {
      const [latest, stats, days] = await Promise.all([
        sql`select action,reason,observed_at,block,amount_in,amount_out,gas,version,market from paper_ticks where owner=${owner} and strategy=${a.strategy} order by slot desc limit 12`,
        sql`with marks as(select *,greatest(10000000000,max(equity) over(order by slot)) as peak from paper_ticks where owner=${owner} and strategy=${a.strategy}) select count(*)::int as observations,count(*) filter(where action<>'hold')::int as fills,coalesce(max((peak-equity)/peak),0)::float as drawdown,(array_agg(equity order by slot desc))[1] as last from marks`,
        sql`with closes as (select distinct on ((observed_at at time zone 'UTC')::date) (observed_at at time zone 'UTC')::date as day,equity from paper_ticks where owner=${owner} and strategy=${a.strategy} and (observed_at at time zone 'UTC')::date < (now() at time zone 'UTC')::date and extract(hour from observed_at at time zone 'UTC')=23 order by (observed_at at time zone 'UTC')::date,observed_at desc) select count(*)::int as days,avg(c.equity/p.equity-1)::float as average from closes c join closes p on p.day=c.day-1`,
      ]);
      return {
        strategy: a.strategy,
        version: rules[a.strategy as Strategy].version,
        startedAt: a.started_at,
        scheduled: a.scheduled,
        cash: a.cash,
        units: a.units,
        fees: a.fees,
        initial: capital.toString(),
        equity: stats[0].last ?? capital.toString(),
        observations: stats[0].observations,
        fills: stats[0].fills,
        drawdown: stats[0].drawdown,
        days: days[0].days,
        average: days[0].average,
        history: latest,
      };
    }),
  );
}
