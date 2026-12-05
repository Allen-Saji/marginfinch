import replay from "../../../evidence/paper-replay.json";
import Link from "next/link";
import { paperApi, utc, percent, whbar, type Catalog } from "../../lib/paper";
export default async function CatalogPage() {
  let data: Catalog | null = null;
  try {
    const r = await fetch(paperApi + "/catalog", {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (r.ok) data = await r.json();
  } catch {
    /* Retain the workspace and journal links when the metrics service is down. */
  }
  return (
    <main id="main" className="wrap interior paperdesk">
      <div className="pagehead">
        <div>
          <span className="kicker">Reference agents / WHBAR &amp; SAUCE</span>
          <h1>
            Strategy <em>catalog.</em>
          </h1>
          <p>
            Two paper strategies, the same 100 WHBAR starting balance, and one
            hold benchmark.
          </p>
        </div>
        <Link className="hot" href="/workspace">
          Open my paper desk
        </Link>
      </div>
      {data ? (
        <>
          <section className="stratgrid">
            {data.agents.map((a) => (
              <article key={a.strategy} className="panel">
                <div className="paneltop">
                  <span className="kicker">{a.version}</span>
                  <span className="tag">Forward paper run</span>
                </div>
                <h2>{data.rules[a.strategy].name}</h2>
                <p>{data.rules[a.strategy].description}</p>
                <dl className="paperstats">
                  <div>
                    <dt>Net return vs hold</dt>
                    <dd>
                      {a.observations
                        ? percent(Number(a.equity) / Number(a.initial) - 1)
                        : "Awaiting run"}
                    </dd>
                  </div>
                  <div>
                    <dt>Worst drawdown</dt>
                    <dd>
                      {a.observations ? percent(a.drawdown) : "Awaiting run"}
                    </dd>
                  </div>
                  <div>
                    <dt>Average daily return</dt>
                    <dd>
                      {a.average === null
                        ? "Collecting history"
                        : percent(a.average)}
                    </dd>
                  </div>
                  <div>
                    <dt>Completed return days</dt>
                    <dd>{a.days}</dd>
                  </div>
                  <div>
                    <dt>Decisions / paper fills</dt>
                    <dd>
                      {a.observations} / {a.fills}
                    </dd>
                  </div>
                  <div>
                    <dt>Modeled gas spent</dt>
                    <dd>{whbar(a.fees)} WHBAR</dd>
                  </div>
                  <div>
                    <dt>Scheduled personal desks</dt>
                    <dd>
                      {data.adoption.find((x) => x.strategy === a.strategy)
                        ?.active ?? 0}
                    </dd>
                  </div>
                </dl>
                {a.history[0] && (
                  <div className="paperdecision">
                    <span className="kicker">
                      Latest decision / {a.history[0].action}
                    </span>
                    <p>{a.history[0].reason}</p>
                    <small>
                      {utc(a.history[0].observed_at)} / Block{" "}
                      {a.history[0].block}
                    </small>
                  </div>
                )}
                <p className="paperfine">Tracking since {utc(a.startedAt)}.</p>
              </article>
            ))}
          </section>
          <section className="panel paperexplain">
            <h2>How to read these numbers</h2>
            <p>
              Reference agents run every 15 minutes. The {data.model} compares
              recent price moves with three historical neighbors. It can veto a
              rule signal. Each fill uses the order-size router quote and a gas
              allowance of 200,000 units at the observed testnet gas price.
            </p>
            <p>
              Holding keeps the original 100 WHBAR. Drawdown measures the
              largest decline from a recorded equity peak. Daily averages use
              consecutive UTC closing observations in the final hour of
              completed days. Personal desks are counted separately from the
              performance sample.
            </p>
          </section>
        </>
      ) : (
        <p role="status">
          Reference metrics are temporarily unavailable. Refresh to retry.
        </p>
      )}
      <section
        className="panel paperexplain"
        aria-label="Historical strategy replay"
      >
        <span className="kicker">
          Historical replay / {replay.start.slice(0, 10)} UTC
        </span>
        <h2>One trading day, replayed</h2>
        <p>
          Each strategy started with 100 paper WHBAR. We replayed the day's pool
          events at 15-minute intervals, using only data available at each
          decision. Gas was modeled at {whbar(replay.gasTinybars)} WHBAR per
          fill using the rate observed at block {replay.gasSampleBlock}.
        </p>
        <div className="stratgrid">
          {replay.results.map((r) => (
            <article key={r.strategy}>
              <h3>
                {r.strategy === "trend" ? "Trend following" : "Mean reversion"}
              </h3>
              <p>
                {percent(r.netReturn)} net return / {r.fills} fills /{" "}
                {r.decisions} decisions
              </p>
              <p>Most frequent decision reason: {r.frequentReason}</p>
            </article>
          ))}
        </div>
        <a href={replay.source}>Inspect the pool event source</a>
      </section>
      <p className="paperintro">
        <Link href="/strategies/journal">
          View the funded testnet strategy journal
        </Link>
      </p>
    </main>
  );
}
