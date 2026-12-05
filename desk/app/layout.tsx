import type { Metadata } from "next";
import { headers } from "next/headers";
import { Navigation, Footer } from "./chrome";
import "./style.css";
import "./paper.css";
const title = "Marginfinch | Onchain trading desk";
const description =
  "Explore trading mandates, strategy decisions and verified Hedera testnet receipts.";
const preview = {
  url: "/images/marginfinch-og.png",
  width: 1200,
  height: 630,
  alt: "Marginfinch on Hedera testnet. A trading desk for onchain agents, with three finches in flight.",
};

async function deskOrigin() {
  if (process.env.DESK_PUBLIC_ORIGIN)
    return new URL(process.env.DESK_PUBLIC_ORIGIN);
  if (process.env.VERCEL_URL)
    return new URL("https://" + process.env.VERCEL_URL);
  const host = (await headers()).get("host") ?? "localhost";
  const local = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]+)?$/i.test(host);
  return new URL((local ? "http://" : "https://") + host);
}

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: await deskOrigin(),
    title: { default: title, template: "%s | Marginfinch" },
    description,
    openGraph: {
      type: "website",
      siteName: "Marginfinch",
      description,
      images: [preview],
    },
    twitter: { card: "summary_large_image", description, images: [preview] },
  };
}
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
