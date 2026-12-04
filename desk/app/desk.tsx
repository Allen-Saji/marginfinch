"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

type Row = {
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
type Decision = {
  kind: string;
  mode: string;
  strategy: string;
  reason: string | null;
  action: string | null;
  status: string;
  at: string;
  model?: string | null;
  executionNote?: string | null;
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
const explorer = "https://hashscan.io/testnet";
function amount(raw: string | bigint, decimals = 8, places = 4) {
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
const clock = (n: string) =>
  new Date(Number(n) * 1000).toISOString().slice(11, 19);
const compact = (s: string) => s.slice(0, 7) + "..." + s.slice(-5);
const date = (d: string) =>
  new Date(d).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
export default function Desk({ run }: { run: Evidence }) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [filter, setFilter] = useState("All"),
    [open, setOpen] = useState<string | null>(null),
    [tab, setTab] = useState<"receipts" | "decisions">("receipts");
  const rows = [...run.rows].reverse(),
    kinds = ["All", ...Array.from(new Set(rows.map((r) => r.category)))];
  const filtered = rows.filter(
    (r) => filter === "All" || r.category === filter,
  );
  const fills = rows.filter((r) => r.fill),
    charges = run.rows.filter((r) => r.category !== "Funding" && !r.sponsored),
    cost = charges.reduce((n, r) => n + BigInt(r.fee), 0n);
  const peak = charges.reduce(
    (n, r) => (BigInt(r.fee) > n ? BigInt(r.fee) : n),
    1n,
  );
  const serviceMargin = run.payments.reduce(
    (n, x) => n + BigInt(x.amount) * (x.direction === "input" ? -1n : 1n),
    0n,
  );
  const p = run.metrics?.performance,
    active = run.state === "Active",
    principal = BigInt(run.inventory.a) + BigInt(run.inventory.b) > 0n;
  const state = active && !principal ? "Awaiting inventory" : run.state;
  const latest = [...run.decisions]
    .reverse()
    .find((d) => d.mode === "testnet" && d.model && d.kind === "trade");
  const showRow = (id: string) => {
    setTab("receipts");
    setFilter("All");
    setOpen(id);
    document
      .getElementById("activity")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return (
    <>
      <header>
        <div className="shell nav">
          <a className="brand" href="#overview">
            <span className="mark" aria-hidden="true">
              M
            </span>
            Marginfinch
          </a>
          <a href="#activity">Activity</a>
          <a href="#accounts">Accounts</a>
          <span className="network">
            <i />
            {run.network}
          </span>
        </div>
      </header>
      <main className="shell" id="overview">
        <div className="mast">
          <div>
            <div className="eyebrow">WHBAR / SAUCE</div>
            <h1>
              Trading desk<span>.</span>
            </h1>
          </div>
          <div className="asof">
            Last verified{" "}
            <button
              className="refresh"
              onClick={() => startRefresh(() => router.refresh())}
              disabled={refreshing}
              aria-label="Refresh verified snapshot"
            >
              {refreshing ? "Checking..." : "Refresh"}
            </button>
            <br />
            <strong>
              {date(run.asOf)} &middot; {run.asOf.slice(11, 16)} UTC
            </strong>
          </div>
        </div>
        <section className="hero" aria-label="Funded strategy">
          <article className="position">
            <div className="herohead">
              <span className="eyebrow">Strategy vault</span>
              <span className="status">{state}</span>
            </div>
            <h2>Generation 01</h2>
            <a
              className="address"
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
                  {amount(run.inventory.a)} <em>WHBAR</em>
                </strong>
              </div>
              <div>
                <small>Token inventory</small>
                <strong>
                  {amount(run.inventory.b, 6)} <em>SAUCE</em>
                </strong>
              </div>
            </div>
          </article>
          <article className="fees">
            <div className="herohead">
              <span className="eyebrow">Network fees</span>
              <span className="unit">HBAR</span>
            </div>
            <div className="big">{amount(cost)}</div>
            <div className="bars" aria-label="Network fee by transaction">
              {charges.map((r) => (
                <button
                  key={r.id}
                  onClick={() => showRow(r.id)}
                  aria-label={r.title + ", " + amount(r.fee) + " HBAR"}
                  title={r.title + " / " + amount(r.fee) + " HBAR"}
                >
                  <span
                    style={{
                      height:
                        Math.max(3, Number((BigInt(r.fee) * 100n) / peak)) +
                        "%",
                    }}
                  />
                </button>
              ))}
            </div>
            <div className="under">
              {charges.length} project transactions <span>Fee per receipt</span>
            </div>
          </article>
        </section>
        <section className="metrics" aria-label="Performance">
          <div>
            <small>Trading P&amp;L</small>
            <strong>
              {p ? amount(p.tradingPnlAfterRecordedCostsTinybars) : "Pending"}
            </strong>
            <span>
              {p
                ? "HBAR after recorded costs"
                : "Needs an opening inventory mark"}
            </span>
          </div>
          <div>
            <small>Hold benchmark</small>
            <strong>{p ? amount(p.holdPnlTinybars) : "Pending"}</strong>
            <span>
              {p ? "HBAR over the same window" : "Same starting portfolio"}
            </span>
          </div>
          <div>
            <small>Service margin</small>
            <strong>
              {run.metrics
                ? amount(
                    run.metrics.serviceMarginBeforeUnrecordedOverheadTinybars,
                  )
                : amount(serviceMargin)}
            </strong>
            <span>
              HBAR &middot; {run.payments.length} settled payment
              {run.payments.length === 1 ? "" : "s"}
            </span>
          </div>
          <div>
            <small>Confirmed fills</small>
            <strong>{fills.length}</strong>
            <span>SaucerSwap V1</span>
          </div>
        </section>
        {latest && (
          <section className="brief" aria-label="Latest strategy decision">
            <div>
              <small>Latest funded decision</small>
              <h2>{latest.action ?? latest.status}</h2>
            </div>
            <div>
              <p>{latest.reason}</p>
              <small>
                {latest.model} / {latest.status}
              </small>
            </div>
          </section>
        )}
        <section id="activity">
          <div className="sectionhead">
            <h2>Activity</h2>
            <div className="tabs" aria-label="Activity view">
              {(["receipts", "decisions"] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setTab(v)}
                  aria-pressed={tab === v}
                >
                  {v === "receipts" ? "Receipts" : "Decisions"}
                </button>
              ))}
            </div>
          </div>
          {tab === "receipts" ? (
            <>
              <div className="filters">
                {kinds.map((k) => (
                  <button
                    aria-pressed={filter === k}
                    key={k}
                    onClick={() => setFilter(k)}
                  >
                    {k}
                  </button>
                ))}
              </div>
              <div className="table">
                <div className="tablehead">
                  <span>Time (UTC)</span>
                  <span>Transaction</span>
                  <span>Outcome</span>
                  <span>Fee (HBAR)</span>
                </div>
                {filtered.map((r) => (
                  <div key={r.id}>
                    <button
                      className="tx"
                      aria-expanded={open === r.id}
                      onClick={() => setOpen(open === r.id ? null : r.id)}
                    >
                      <time>{clock(r.time)}</time>
                      <span className="txTitle">
                        {r.title}
                        {r.fill && (
                          <small>
                            {amount(r.fill.input, r.fill.aToB ? 8 : 6)}{" "}
                            {r.fill.aToB ? "WHBAR" : "SAUCE"} to{" "}
                            {amount(r.fill.output, r.fill.aToB ? 6 : 8)}{" "}
                            {r.fill.aToB ? "SAUCE" : "WHBAR"}
                          </small>
                        )}
                        {r.cost && <small>{amount(r.cost)} HBAR paid</small>}
                        {r.credit && <small>+{amount(r.credit)} HBAR</small>}
                      </span>
                      <span
                        className={r.status === "success" ? "ok" : "warning"}
                      >
                        {r.status === "success" ? "Confirmed" : "Reverted"}
                      </span>
                      <span className="num">
                        {amount(r.fee)}
                        {r.sponsored && <small>Sponsored</small>}{" "}
                        <b>{open === r.id ? "-" : "+"}</b>
                      </span>
                    </button>
                    {open === r.id && (
                      <div className="detail">
                        <div>
                          <small>Transaction ID</small>
                          <code>{r.id}</code>
                        </div>
                        <div>
                          <small>Consensus timestamp</small>
                          <code>{r.time}</code>
                        </div>
                        <a
                          href={explorer + "/transaction/" + r.id}
                          target="_blank"
                          rel="noreferrer"
                        >
                          View receipt &#8599;
                        </a>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="decisions">
              {run.decisions.length ? (
                [...run.decisions].reverse().map((d, i) => (
                  <article key={i}>
                    <small>
                      {d.mode} / {d.strategy}
                    </small>
                    <h3>{d.action ?? d.kind}</h3>
                    <p>{d.reason ?? d.status}</p>
                    {d.executionNote && (
                      <p>
                        <strong>Execution:</strong> {d.executionNote}
                      </p>
                    )}
                    <p className="unit">
                      {d.model} &middot; {d.status} &middot; {date(d.at)}
                      {d.inputReceipt && (
                        <>
                          {" "}
                          &middot;{" "}
                          <a
                            href={explorer + "/transaction/" + d.inputReceipt}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Input receipt &#8599;
                          </a>
                        </>
                      )}
                    </p>
                  </article>
                ))
              ) : (
                <p>
                  No strategy decision has been recorded for this generation.
                </p>
              )}
            </div>
          )}
        </section>
        {run.generations.length > 0 && (
          <section className="lineage">
            <div className="sectionhead">
              <h2>Strategies</h2>
            </div>
            {run.generations.map((g, i) => (
              <div key={i}>
                <strong>
                  {g.replacement
                    ? "Successor"
                    : g.status === "paper"
                      ? "Challenger"
                      : "Generation 01"}
                </strong>
                <span>
                  {g.strategy === "trend"
                    ? "Trend following"
                    : "Mean reversion"}
                </span>
                <small>
                  {g.status === "paper" ? "Paper trading" : g.status}
                </small>
              </div>
            ))}
          </section>
        )}
        <section id="accounts">
          <div className="sectionhead">
            <h2>Accounts</h2>
            <span className="unit">Chain {run.chainId}</span>
          </div>
          <div className="accounts">
            {Object.entries(run.roles).map(([role, address]) => (
              <a
                key={role}
                href={explorer + "/account/" + address}
                target="_blank"
                rel="noreferrer"
              >
                <small>{role}</small>
                <strong>{compact(address)} &#8599;</strong>
              </a>
            ))}
          </div>
        </section>
      </main>
      <footer className="shell">
        <span>Marginfinch</span>
        <span>Testnet execution records</span>
      </footer>
    </>
  );
}
