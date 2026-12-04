import type { Metadata } from "next";
import "./style.css";

export const metadata: Metadata = {
  title: "Marginfinch | Trading desk",
  description:
    "Hedera testnet trading decisions, balances and execution receipts.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
