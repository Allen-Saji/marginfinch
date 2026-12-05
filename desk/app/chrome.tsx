"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition, useEffect } from "react";
import { date } from "../lib/evidence";
export function Wordmark() {
  return (
    <span className="wordmark">
      <span aria-hidden="true" className="finch-mark" />
      Marginfinch
    </span>
  );
}
export function Navigation() {
  const pathname = usePathname(),
    [menu, setMenu] = useState(false);
  const router = useRouter();
  useEffect(() => {
    if (pathname !== "/") return;
    const routes: Record<string, string> = {
      "#overview": "/desk",
      "#activity": "/receipts",
      "#accounts": "/desk#accounts",
    };
    const target = routes[window.location.hash];
    if (target) router.replace(target);
  }, [pathname, router]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menu]);
  const items =
    pathname === "/"
      ? [
          ["/workspace", "My desk"],
          ["/strategies", "Strategies"],
          ["/receipts", "Receipts"],
          ["/reports", "Research"],
        ]
      : [
          ["/workspace", "My desk"],
          ["/strategies", "Strategies"],
          ["/receipts", "Receipts"],
          ["/reports", "Research"],
        ];
  return (
    <header className="topbar">
      <div className="wrap navinner">
        <Link
          aria-label="Marginfinch home"
          href="/"
          onClick={() => setMenu(false)}
        >
          <Wordmark />
        </Link>
        <nav
          id="main-nav"
          className={menu ? "menu open" : "menu"}
          aria-label="Primary"
        >
          {items.map(([href, label]) => (
            <Link
              key={href}
              href={href}
              onClick={() => setMenu(false)}
              aria-current={pathname === href ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
        {pathname === "/" ? (
          <Link className="hot navcta" href="/workspace">
            My desk <span aria-hidden="true">&#8599;</span>
          </Link>
        ) : (
          <span className="network">
            <i />
            Hedera testnet
          </span>
        )}
        <button
          className="mobilemenu"
          aria-expanded={menu}
          aria-controls="main-nav"
          onClick={() => setMenu(!menu)}
        >
          {menu ? "Close" : "Menu"}
        </button>
      </div>
    </header>
  );
}
export function Footer() {
  return (
    <footer>
      <div className="wrap foot">
        <Link href="/" aria-label="Marginfinch home">
          <Wordmark />
        </Link>
        <span>Hedera testnet</span>
        <Link href="/desk">Trading desk</Link>
        <Link href="/receipts">Receipt ledger</Link>
      </div>
    </footer>
  );
}
export function VerifiedAt({ asOf }: { asOf: string }) {
  const router = useRouter(),
    [busy, start] = useTransition();
  return (
    <div className="verified">
      <span>
        Verified {date(asOf)} <br />
        {asOf.slice(11, 19)} UTC
      </span>
      <button
        className="iconbtn"
        title="Refresh verified snapshot"
        aria-label="Refresh verified snapshot"
        disabled={busy}
        onClick={() => start(() => router.refresh())}
      >
        {busy ? "..." : "\u21bb"}
      </button>
    </div>
  );
}
