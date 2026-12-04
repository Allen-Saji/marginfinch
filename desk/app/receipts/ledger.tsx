"use client";
import { useState, useEffect } from "react";
import {
  amount,
  clock,
  date,
  transactionURL,
  type Evidence,
} from "../../lib/evidence";
import { VerifiedAt } from "../chrome";
export default function Ledger({
  run,
  selected,
}: {
  run: Evidence;
  selected: string | null;
}) {
  const [filter, setFilter] = useState("All"),
    [query, setQuery] = useState(""),
    [open, setOpen] = useState(selected);
  useEffect(() => {
    if (selected)
      document
        .getElementById("receipt-" + selected)
        ?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const rows = [...run.rows].reverse(),
    categories = ["All", ...new Set(rows.map((r) => r.category))];
  const visible = rows.filter(
    (r) =>
      (filter === "All" || filter === r.category) &&
      [r.title, r.id, r.category, r.hash ?? "", r.sender]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <main className="wrap interior" id="main">
      <div className="pagehead">
        <div>
          <span className="kicker">Hedera consensus records</span>
          <h1>
            Receipt <em>ledger.</em>
          </h1>
          <p>
            Verify funding, network fees and research payments from the current
            run.
          </p>
        </div>
        <VerifiedAt asOf={run.asOf} />
      </div>
      <div className="ledgerbox">
        <div className="ledgercontrols">
          <div className="segments" aria-label="Filter receipts">
            {categories.map((k) => (
              <button
                key={k}
                aria-pressed={filter === k}
                onClick={() => setFilter(k)}
              >
                {k}
              </button>
            ))}
          </div>
          <label className="search">
            <span aria-hidden="true" />
            <input
              aria-label="Search receipts"
              type="search"
              placeholder="Search receipts"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
        <div className="tablehead receiptgrid">
          <span>Time (UTC)</span>
          <span>Transaction</span>
          <span>Outcome</span>
          <span>Fee (HBAR)</span>
          <span />
        </div>
        {visible.map((r) => (
          <div className="receiptitem" id={"receipt-" + r.id} key={r.id}>
            <button
              className="receiptgrid receiptbutton"
              onClick={() => setOpen(open === r.id ? null : r.id)}
              aria-expanded={open === r.id}
            >
              <time>{clock(r.time)}</time>
              <strong>
                {r.title}
                <small>
                  {r.category}
                  {r.credit ? " / +" + amount(r.credit) + " HBAR" : ""}
                  {r.cost ? " / " + amount(r.cost) + " HBAR paid" : ""}
                  {r.fill
                    ? " / " +
                      amount(r.fill.input, r.fill.aToB ? 8 : 6) +
                      " " +
                      (r.fill.aToB ? "WHBAR" : "SAUCE") +
                      " to " +
                      amount(r.fill.output, r.fill.aToB ? 6 : 8) +
                      " " +
                      (r.fill.aToB ? "SAUCE" : "WHBAR")
                    : ""}
                </small>
              </strong>
              <span className="outcome">
                {r.status === "success" ? "Confirmed" : "Reverted"}
              </span>
              <span className="fee mono">
                {amount(r.fee)}
                {r.sponsored && <small>Sponsored</small>}
              </span>
              <span className="expand" aria-hidden="true">
                {open === r.id ? "-" : "+"}
              </span>
            </button>
            {open === r.id && (
              <div className="receiptinfo">
                <div>
                  <small>Transaction ID</small>
                  <code>{r.id}</code>
                </div>
                <div>
                  <small>
                    Consensus time /{" "}
                    {date(new Date(Number(r.time) * 1000).toISOString())}
                  </small>
                  <code>{r.time}</code>
                </div>
                <a href={transactionURL(r.id)} target="_blank" rel="noreferrer">
                  View on HashScan &#8599;
                </a>
              </div>
            )}
          </div>
        ))}
        {!visible.length && (
          <div className="empty">
            <h2>No matching receipts</h2>
            <button
              className="ghost"
              onClick={() => {
                setQuery("");
                setFilter("All");
              }}
            >
              Clear filters
            </button>
          </div>
        )}
        <div className="ledgerfoot" role="status">
          {visible.length} of {rows.length} receipts
        </div>
      </div>
    </main>
  );
}
