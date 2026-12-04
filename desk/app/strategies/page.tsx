import type { Metadata } from "next";
import { loadRun } from "../../lib/load";
import Journal from "./journal";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Strategy journal" };
export default async function Strategies() {
  return <Journal run={await loadRun()} />;
}
