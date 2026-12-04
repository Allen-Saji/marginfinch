import type { Metadata } from "next";
import { Navigation, Footer } from "./chrome";
import "./style.css";
export const metadata: Metadata = {
  title: {
    default: "Marginfinch | Onchain trading desk",
    template: "%s | Marginfinch",
  },
  description:
    "Explore trading mandates, strategy decisions and verified Hedera testnet receipts.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://api.fontshare.com" />
        <link
          rel="preconnect"
          href="https://cdn.fontshare.com"
          crossOrigin="anonymous"
        />
        <link
          rel="stylesheet"
          href="https://api.fontshare.com/v2/css?f[]=satoshi@400,500,700&display=swap"
        />
      </head>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <Navigation />
        {children}
        <Footer />
      </body>
    </html>
  );
}
