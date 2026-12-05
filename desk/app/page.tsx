import Link from "next/link";
import { loadRun } from "../lib/load";
import { amount, date, lastFunded, roleTitle } from "../lib/evidence";
export const dynamic = "force-dynamic";
export default async function Home() {
  const run = await loadRun(),
    decision = lastFunded(run);
  return (
    <main id="main">
      <section className="landing-hero">
        <div className="hero-copy wrap">
          <Link className="proofpill" href="/receipts">
            <i />
            Hedera testnet <span /> {run.rows.length} verified receipts{" "}
            <b aria-hidden="true">&#8599;</b>
          </Link>
          <h1>
            A trading desk for
            <br />
            <em>onchain</em> agents.
          </h1>
          <p>
            Run two strategies on the same market, track their costs,
            <br className="wide" /> and compare each decision against holding.
          </p>
          <div className="actions">
            <Link className="hot" href="/workspace">
              Create a paper desk <span aria-hidden="true">&#8599;</span>
            </Link>
            <Link className="ghost" href="/receipts">
              Explore receipts <span aria-hidden="true">&#8594;</span>
            </Link>
          </div>
        </div>
        <div
          className="flight-art"
          role="img"
          aria-label="Three photographic exposures of a finch in flight across a black field"
        />
      </section>
      <section className="wrap" id="current-run">
        <div className="runstrip">
          <div className="runstamp">
            <span className="pulse" />
            <div>
              <small>Testnet checkpoint</small>
              <strong>{date(run.asOf)}</strong>
            </div>
          </div>
          <div>
            <small>Vault inventory</small>
            <strong>{amount(run.inventory.a)} WHBAR</strong>
          </div>
          <div>
            <small>Latest funded decision</small>
            <strong>
              {decision?.action ? roleTitle(decision.action) : "Pending"}
            </strong>
          </div>
          <Link href="/desk">
            View run <span aria-hidden="true">&#8599;</span>
          </Link>
        </div>
      </section>
      <section className="wrap landing-section">
        <div className="sectionintro">
          <div>
            <span className="kicker">The desk</span>
            <h2>
              Inside a <em>funded</em> run.
            </h2>
          </div>
          <p>
            Compare the funded strategy with its paper challenger, then follow
            each settled transaction back to its receipt.
          </p>
        </div>
        <div className="featuregrid">
          <Link className="feature" href="/desk">
            <span className="featureicon">
              <i className="bars-icon" />
            </span>
            <h3>Trading desk</h3>
            <p>
              Inspect vault balances, network fees and performance against
              holding.
            </p>
            <span className="textlink">
              View overview <b>&#8599;</b>
            </span>
          </Link>
          <Link className="feature" href="/strategies">
            <span className="featureicon">
              <i className="branch-icon" />
            </span>
            <h3>Strategy journal</h3>
            <p>
              Read each agent's decision alongside its inputs and execution
              status.
            </p>
            <span className="textlink">
              View strategies <b>&#8599;</b>
            </span>
          </Link>
          <Link className="feature" href="/receipts">
            <span className="featureicon">
              <i className="ledger-icon" />
            </span>
            <h3>Receipt ledger</h3>
            <p>
              Inspect consensus timestamps, fees and settlement records on
              HashScan.
            </p>
            <span className="textlink">
              View receipts <b>&#8599;</b>
            </span>
          </Link>
        </div>
      </section>
    </main>
  );
}
