import Link from "next/link";
import {
  amount,
  compact,
  date,
  explorer,
  lastFunded,
  receiptPath,
  roleTitle,
  type Evidence,
} from "../lib/evidence";
import { VerifiedAt } from "./chrome";
export default function Desk({ run }: { run: Evidence }) {
  const charges = run.rows.filter(
      (r) => r.category !== "Funding" && !r.sponsored,
    ),
    total = charges.reduce((v, r) => v + BigInt(r.fee), 0n),
    peak = charges.reduce(
      (n, r) => (BigInt(r.fee) > n ? BigInt(r.fee) : n),
      1n,
    );
  const perf = run.metrics?.performance,
    latest = lastFunded(run),
    rows = [...run.rows].reverse();
  const margin =
    run.metrics?.serviceMarginBeforeUnrecordedOverheadTinybars ??
    run.payments.reduce(
      (v, p) => v + BigInt(p.amount) * (p.direction === "input" ? -1n : 1n),
      0n,
    );
  return (
    <main id="main" className="wrap interior">
      <div className="pagehead">
        <div>
          <span className="kicker">WHBAR / SAUCE</span>
          <h1>
            Trading <em>desk.</em>
          </h1>
        </div>
        <VerifiedAt asOf={run.asOf} />
      </div>
      <div className="overviewgrid">
        <section className="vault panel">
          <div className="paneltop">
            <span className="kicker">Strategy vault</span>
            <span className="tag">
              <i />
              {run.state}
            </span>
          </div>
          <h2>Generation 01</h2>
          <a
            className="mono outbound"
            href={explorer + "/contract/" + run.vault}
            target="_blank"
            rel="noreferrer"
          >
            {compact(run.vault)} &#8599;
          </a>
          <div className="balances">
            <div>
              <small>Vault inventory</small>
              <strong>
                {amount(run.inventory.a)} <b>WHBAR</b>
              </strong>
            </div>
            <div>
              <small>Token inventory</small>
              <strong>
                {amount(run.inventory.b, 6)} <b>SAUCE</b>
              </strong>
            </div>
          </div>
        </section>
        <section className="panel gas">
          <div className="paneltop">
            <span className="kicker">Network fees</span>
            <small>HBAR</small>
          </div>
          <strong className="huge">{amount(total)}</strong>
          <div className="feegraph">
            {charges.map((r) => (
              <Link
                key={r.id}
                href={receiptPath(r.id)}
                title={r.title + " / " + amount(r.fee) + " HBAR"}
                aria-label={r.title + ", " + amount(r.fee) + " HBAR"}
              >
                <span
                  style={{
                    height:
                      Math.max(4, Number((BigInt(r.fee) * 100n) / peak)) + "%",
                  }}
                />
              </Link>
            ))}
          </div>
          <small>Project-paid fees across {charges.length} transactions</small>
        </section>
      </div>
      <div className="metricrow">
        {[
          [
            "Trading P&L",
            perf
              ? amount(perf.tradingPnlAfterRecordedCostsTinybars)
              : "Pending",
            "HBAR after recorded costs",
          ],
          [
            "Hold benchmark",
            perf ? amount(perf.holdPnlTinybars) : "Pending",
            "HBAR over the same window",
          ],
          ["Service margin", amount(margin), "HBAR, before unrecorded costs"],
          [
            "Confirmed fills",
            String(rows.filter((r) => r.fill).length),
            "SaucerSwap V1",
          ],
        ].map(([k, v, t]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{v}</strong>
            <small>{t}</small>
          </div>
        ))}
      </div>
      <div className="overviewgrid lower">
        <section className="panel">
          <div className="paneltop">
            <span className="kicker">Latest funded decision</span>
            <Link
              href="/strategies/journal"
              className="arrowlink"
              aria-label="Open strategy journal"
            >
              &#8599;
            </Link>
          </div>
          <h2>{latest?.action ? roleTitle(latest.action) : "Pending"}</h2>
          <p>
            {latest?.reason ?? "No funded strategy decision has been recorded."}
          </p>
          {latest && (
            <small>
              {latest.model} / {date(latest.at)}
            </small>
          )}
        </section>
        <section className="panel">
          <div className="paneltop">
            <span className="kicker">Recent receipts</span>
            <Link
              href="/receipts"
              className="arrowlink"
              aria-label="Open receipt ledger"
            >
              &#8599;
            </Link>
          </div>
          <div className="recent">
            {rows.slice(0, 3).map((r) => (
              <Link key={r.id} href={receiptPath(r.id)}>
                {r.title}
                <small>
                  {r.status === "success" ? "Confirmed" : "Reverted"} &#8599;
                </small>
              </Link>
            ))}
          </div>
        </section>
      </div>
      <section id="accounts" className="sectionblock">
        <div className="minihead">
          <h2>Run accounts</h2>
          <small>Chain {run.chainId}</small>
        </div>
        <div className="accountgrid">
          {Object.entries(run.roles).map(([k, a]) => (
            <a
              key={k}
              href={explorer + "/account/" + a}
              target="_blank"
              rel="noreferrer"
            >
              <small>{roleTitle(k)}</small>
              <strong className="mono">{compact(a)} &#8599;</strong>
            </a>
          ))}
        </div>
      </section>
    </main>
  );
}
