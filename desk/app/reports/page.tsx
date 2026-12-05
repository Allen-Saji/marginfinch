import type { Metadata } from "next";
export const metadata: Metadata = { title: "Research reports" };
const checkout =
  "https://br-withered-frog-bcyve5zv-reports.compute.c-16.us-east-1.aws.neon.tech/reports/whbar-sauce-43947162";
export const dynamic = "force-dynamic";
async function settledSales() {
  try {
    const r = await fetch(new URL("/sales", checkout), {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return null;
    const sales = (await r.json()) as {
      count: string;
      tinybars: string;
      recent: string[];
    };
    if (
      !/^\d+$/.test(sales.count) ||
      !/^\d+$/.test(sales.tinybars) ||
      !Array.isArray(sales.recent)
    )
      return null;
    return sales;
  } catch {
    return null;
  }
}
export default async function Reports() {
  const sales = await settledSales();
  return (
    <main className="wrap interior" id="main">
      <div className="pagehead">
        <div>
          <span className="kicker">SaucerSwap V1 / Hedera testnet</span>
          <h1>
            Research <em>reports.</em>
          </h1>
          <p>
            What would a small WHBAR order have bought? Compare three order
            sizes at the same block.
          </p>
        </div>
      </div>
      <section className="stratgrid">
        <article className="panel">
          <span className="kicker">Block 43947162</span>
          <h2>WHBAR / SAUCE quote sheet</h2>
          <p>
            Includes forward and reverse quotes for 0.01, 0.05 and 0.1 WHBAR,
            pool reserves and vault inventory. Both directions use the same
            reserves. Gas is excluded.
          </p>
          <p>Price: 0.002 testnet HBAR. Payee: 0.0.11732154.</p>
          <a href={checkout} className="hot navcta">
            View payment terms
          </a>
        </article>
        <article className="panel">
          <span className="kicker">For buyers</span>
          <h2>Get the report</h2>
          <p>
            Use an x402 v2 Hedera client. Keep the X-Report-Token from the
            challenge and send it with your signed payment. One confirmed
            payment unlocks the JSON report.
          </p>
          <p>
            For the Node.js client, download the script, inspect it, then follow
            the setup instructions. Your testnet signing key stays on your
            machine.
          </p>
          <a href="/buyer-guide.txt">Buyer instructions</a>
          {" / "}
          <a href="/buy-report.mjs" download>
            Download client
          </a>
        </article>
      </section>
      <section className="panel" aria-label="Report sales">
        <h2>Settled purchases</h2>
        {sales ? (
          <>
            <p>
              {sales.count} confirmed. Gross receipts: {sales.tinybars}{" "}
              tinybars.
            </p>
            {sales.recent.map((id) => (
              <p key={id}>
                <a
                  href={
                    "https://hashscan.io/testnet/transaction/" +
                    encodeURIComponent(id)
                  }
                >
                  {id}
                </a>
              </p>
            ))}
          </>
        ) : (
          <p>Sales ledger temporarily unavailable.</p>
        )}
      </section>
    </main>
  );
}
