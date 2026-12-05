"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { nameOf, percent, utc, whbar, type PaperAgent } from "../../lib/paper";
type Desk = { email: string; agents: PaperAgent[]; model: string };
async function request(path: string, post = false, body?: unknown) {
  const r = await fetch("/api/paper/" + path, {
    method: post ? "POST" : "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401 && path === "me") return null;
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "Request failed.");
  return data;
}
export default function Workspace() {
  const [desk, setDesk] = useState<Desk | null>(null),
    [loading, setLoading] = useState(true),
    [signup, setSignup] = useState(true),
    [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  async function load() {
    try {
      setDesk(await request("me"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const hasSchedule = desk?.agents.some((agent) => agent.scheduled) ?? false;
  useEffect(() => {
    if (!hasSchedule || busy) return;
    let current = true;
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const updated = await request("me");
        if (current) setDesk(updated);
      } catch {
        if (current)
          setMessage("Could not refresh. Showing the last loaded decisions.");
      }
    }, 60000);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [hasSchedule, busy]);
  async function authenticate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy("auth");
    setError("");
    try {
      await request(signup ? "signup" : "signin", true, {
        email: form.get("email"),
        password: form.get("password"),
      });
      const next = await request("me");
      if (!next) throw Error("Sign-in did not establish a session.");
      setDesk(next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  async function action(path: string) {
    setBusy(path);
    setError("");
    setMessage("");
    try {
      const result = await request(path, true);
      if (path === "signout") setDesk(null);
      else {
        setDesk(result);
        setMessage(
          path.endsWith("/run")
            ? "Latest five-minute decision loaded."
            : path.endsWith("/pause")
              ? "Schedule paused."
              : "Schedule enabled.",
        );
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  return (
    <main className="wrap interior paperdesk" id="main">
      <div className="pagehead">
        <div>
          <span className="kicker">Private workspace / paper</span>
          <h1>
            My <em>desk.</em>
          </h1>
          <p>
            {desk
              ? desk.email
              : "Run two strategies on the same market with your own paper balances."}
          </p>
        </div>
        {desk && (
          <button
            className="ghost"
            disabled={!!busy}
            onClick={() => action("signout")}
          >
            Sign out
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="paperalert">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {loading ? (
        <p role="status">Opening your desk...</p>
      ) : !desk ? (
        <section className="stratgrid">
          <form className="panel paperform" onSubmit={authenticate}>
            <h2>{signup ? "Create your desk" : "Welcome back"}</h2>
            <label>
              Email
              <input
                name="email"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={signup ? "new-password" : "current-password"}
                minLength={signup ? 8 : 1}
                maxLength={128}
                required
              />
            </label>
            <button className="hot" disabled={!!busy}>
              {busy ? "Opening..." : signup ? "Create paper desk" : "Sign in"}
            </button>
            <button
              className="paperlink"
              type="button"
              disabled={!!busy}
              onClick={() => {
                setSignup(!signup);
                setError("");
              }}
            >
              {signup
                ? "Already registered? Sign in"
                : "New here? Create a desk"}
            </button>
          </form>
          <article className="panel">
            <span className="kicker">Starting allocation</span>
            <h2>100 WHBAR per strategy</h2>
            <p>
              Both agents start in paper mode with identical balances. Run
              either one, inspect its decision, then choose whether to repeat
              every 15 minutes.
            </p>
            <Link href="/strategies">View reference performance</Link>
          </article>
        </section>
      ) : (
        <>
          <p className="paperintro">
            WHBAR / SAUCE on Hedera testnet. Each strategy starts with 100 paper
            WHBAR. Orders use block-pinned router quotes and a modeled gas cost.
            Decisions share a five-minute market window.
          </p>
          <section className="stratgrid">
            {desk.agents.map((a) => (
              <article className="panel" key={a.strategy}>
                <div className="paneltop">
                  <span className="kicker">{a.version}</span>
                  <span className="tag">
                    {a.scheduled ? "Every 15 min" : "Manual"}
                  </span>
                </div>
                <h2>{nameOf(a.strategy)}</h2>
                <dl className="paperstats">
                  <div>
                    <dt>Paper equity</dt>
                    <dd>{whbar(a.equity).toFixed(4)} WHBAR</dd>
                  </div>
                  <div>
                    <dt>Return vs hold</dt>
                    <dd>
                      {a.observations
                        ? percent(Number(a.equity) / Number(a.initial) - 1)
                        : "Awaiting run"}
                    </dd>
                  </div>
                  <div>
                    <dt>Paper fills</dt>
                    <dd>{a.fills}</dd>
                  </div>
                  <div>
                    <dt>Modeled gas spent</dt>
                    <dd>{whbar(a.fees)} WHBAR</dd>
                  </div>
                </dl>
                <div className="paperactions">
                  <button
                    className="hot"
                    disabled={!!busy}
                    onClick={() => action("agents/" + a.strategy + "/run")}
                  >
                    {busy === "agents/" + a.strategy + "/run"
                      ? "Running..."
                      : "Run now"}
                  </button>
                  <button
                    className="ghost"
                    disabled={!!busy}
                    onClick={() =>
                      action(
                        "agents/" +
                          a.strategy +
                          "/" +
                          (a.scheduled ? "pause" : "schedule"),
                      )
                    }
                  >
                    {a.scheduled ? "Pause schedule" : "Run every 15 min"}
                  </button>
                </div>
                <h3>Recent decisions</h3>
                {!a.history.length ? (
                  <p>No runs yet.</p>
                ) : (
                  <ol className="paperhistory">
                    {a.history.map((h) => (
                      <li key={h.block}>
                        <strong>{h.action.toUpperCase()}</strong>{" "}
                        <time>{utc(h.observed_at)}</time>
                        <p>{h.reason}</p>
                        {h.action !== "hold" && (
                          <p>
                            Paper fill:{" "}
                            {Number(h.amount_in) /
                              (h.action === "buy" ? 1e8 : 1e6)}{" "}
                            {h.action === "buy" ? "WHBAR" : "SAUCE"} to{" "}
                            {Number(h.amount_out) /
                              (h.action === "buy" ? 1e6 : 1e8)}{" "}
                            {h.action === "buy" ? "SAUCE" : "WHBAR"}. Modeled
                            gas: {whbar(h.gas)} WHBAR.
                          </p>
                        )}
                        <small>
                          <a
                            href={
                              "https://testnet.mirrornode.hedera.com/api/v1/blocks/" +
                              h.block
                            }
                          >
                            Block {h.block}
                          </a>{" "}
                          / {h.market.observations} observations
                        </small>
                      </li>
                    ))}
                  </ol>
                )}
              </article>
            ))}
          </section>
          <p className="paperintro">
            Model: {desk.model}.{" "}
            <Link href="/strategies">Compare reference agents</Link>
          </p>
        </>
      )}
    </main>
  );
}
