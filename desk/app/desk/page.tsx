import type { Metadata } from "next";
import { loadRun } from "../../lib/load";
import Desk from "../desk";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Trading desk" };
export default async function Overview() {
  return <Desk run={await loadRun()} />;
}
