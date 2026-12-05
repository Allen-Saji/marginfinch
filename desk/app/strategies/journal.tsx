"use client";
import Link from "next/link";
import { useState } from "react";
import {
  date,
  receiptPath,
  roleTitle,
  strategyName,
  type Evidence,
} from "../../lib/evidence";
import { VerifiedAt } from "../chrome";
export default function Journal({ run }: { run: Evidence }) {
  const [mode, setMode] = useState("All");
  const list = [...run.decisions]
    .reverse()
    .filter(
      (d) =>
        mode === "All" ||
        (mode === "Operator"
          ? d.kind === "commissioning"
          : d.kind !== "commissioning" &&
            d.mode === (mode === "Funded" ? "testnet" : "paper")),
    );
  return (
    <main className="wrap interior" id="main">
      <div className="pagehead">
        <div>
          <span className="kicker">Generation history</span>
          <h1>
            Strategy <em>journal.</em>
          </h1>
          <p>
            Compare the funded strategy with its paper challenger. Inspect the
            evidence behind each decision.
          </p>
        </div>
        <VerifiedAt asOf={run.asOf} />
      </div>
      <section className="stratgrid" aria-label="Strategy generations">
        {run.generations.map((g, i) => (
          <article key={i} className="panel">
            <div className="paneltop">
              <span className="kicker">
                {g.replacement
                  ? "Successor"
                  : g.status === "paper"
                    ? "Paper challenger"
                    : "Generation 01"}
              </span>
              <span className="tag">
                {g.status === "paper" ? "Paper" : roleTitle(g.status)}
              </span>
            </div>
            <h2>{strategyName(g.strategy)}</h2>
            <p>
              {g.status === "paper"
                ? "Evaluated in paper mode against observed pool reserves."
                : "Operates the testnet vault under fixed trade limits."}
            </p>
          </article>
        ))}
      </section>
      <div className="minihead journalhead">
        <h2>Decisions</h2>
        <div className="segments" aria-label="Filter decisions">
          {["All", "Funded", "Paper", "Operator"].map((k) => (
            <button
              key={k}
              aria-pressed={mode === k}
              onClick={() => setMode(k)}
            >
              {k}
            </button>
          ))}
        </div>
      </div>
      <div className="journal">
        {list.map((d, i) => (
          <article key={d.at + "-" + i}>
            <div className="journaldate">
              <small>{date(d.at)}</small>
              <time>{d.at.slice(11, 19)} UTC</time>
            </div>
            <div>
              <div className="entryhead">
                <h3>{d.action ? roleTitle(d.action) : roleTitle(d.kind)}</h3>
                <span className="tag">
                  {d.status === "started" ? "Prepared" : roleTitle(d.status)}
                </span>
              </div>
              <p>{d.reason ?? d.status}</p>
              {d.executionNote && <p className="note">{d.executionNote}</p>}
              <div className="entrymeta">
                <small>
                  {d.kind === "commissioning"
                    ? "Operator check"
                    : strategyName(d.strategy)}{" "}
                  / {d.mode === "paper" ? "Paper" : "Testnet"}
                  {d.model ? " / " + d.model : ""}
                </small>
                {d.auditReceipt && (
                  <p>
                    <Link href={receiptPath(d.auditReceipt)}>
                      View HCS decision receipt
                    </Link>
                  </p>
                )}
                {d.inputReceipt && (
                  <Link href={receiptPath(d.inputReceipt)}>
                    Input receipt &#8599;
                  </Link>
                )}
              </div>
            </div>
          </article>
        ))}
        {!list.length && (
          <p className="empty">No decisions recorded for this filter.</p>
        )}
      </div>
    </main>
  );
}
