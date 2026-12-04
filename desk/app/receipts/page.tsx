import type { Metadata } from "next";
import { loadRun } from "../../lib/load";
import Ledger from "./ledger";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Receipt ledger" };
export default async function Receipts({
  searchParams,
}: {
  searchParams: Promise<{ receipt?: string | string[] }>;
}) {
  const query = await searchParams;
  return (
    <Ledger
      run={await loadRun()}
      selected={typeof query.receipt === "string" ? query.receipt : null}
    />
  );
}
