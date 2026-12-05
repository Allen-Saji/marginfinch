import type { Metadata } from "next";
import Workspace from "./workspace";
export const metadata: Metadata = { title: "My paper desk" };
export default function Page() {
  return <Workspace />;
}
