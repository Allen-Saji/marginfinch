import type { Metadata } from "next";
import { loadRun } from "../../../lib/load";
import Journal from "../journal";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Funded strategy journal" };
export default async function Page() {
  return <Journal run={await loadRun()} />;
}
