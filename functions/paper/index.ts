import { parseTriggerInvocation } from "@neon/functions/triggers";
import { isStrategy, modelName, rules } from "../../src/paper/rules.js";
import { sql, getSample, initDesk, evaluate, desk } from "./engine.js";
const auth =
  "https://ep-delicate-fog-bc9bj8o6.neonauth.c-16.us-east-1.aws.neon.tech/neondb/auth";
const res = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
async function identity(req: Request) {
  const cookie = req.headers
    .get("cookie")
    ?.split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith("__Secure-neon-auth.session_token="));
  if (!cookie) return null;
  const r = await fetch(auth + "/get-session", {
    headers: { cookie },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) {
    if (r.status === 401 || r.status === 403) return null;
    throw Error("Identity unavailable");
  }
  const user = (await r.json())?.user;
  return typeof user?.id === "string" && /^[0-9a-f-]{36}$/i.test(user.id)
    ? user
    : null;
}
export default {
  async fetch(req: Request) {
    const path = new URL(req.url).pathname;
    try {
      if (path === "/cron" && req.method === "POST") {
        const delivery = await parseTriggerInvocation(req);
        if (
          !delivery.ok ||
          delivery.invocation.trigger.name !== "paper-quarter-hour"
        )
          return res({ error: "Invalid schedule" }, 401);
        const m = await getSample();
        const agents =
          await sql`select owner,strategy from paper_agents where scheduled order by owner,strategy`;
        let failures = 0;
        for (const a of agents) {
          try {
            await evaluate(a.owner, a.strategy, m, true);
          } catch {
            failures++;
          }
        }
        return res(
          { processed: agents.length, failures },
          failures ? 503 : 200,
        );
      }
      if (path === "/catalog" && req.method === "GET") {
        const [agents, adoption] = await Promise.all([
          desk("reference"),
          sql`select strategy,count(*)::int as active from paper_agents where owner<>'reference' and scheduled group by strategy`,
        ]);
        return res({ agents, adoption, rules, model: modelName });
      }
      const user = await identity(req);
      if (!user) return res({ error: "Sign in to open your desk." }, 401);
      if (path === "/me" && req.method === "GET") {
        await initDesk(user.id);
        return res({
          email: user.email,
          agents: await desk(user.id),
          model: modelName,
        });
      }
      const match = /^\/agents\/(trend|reversion)\/(run|schedule|pause)$/.exec(
        path,
      );
      if (!match || req.method !== "POST" || !isStrategy(match[1]))
        return res({ error: "Unknown action." }, 404);
      const strategy = match[1];
      await initDesk(user.id);
      if (match[2] === "run")
        await evaluate(user.id, strategy, await getSample());
      else
        await sql`update paper_agents set scheduled=${match[2] === "schedule"} where owner=${user.id} and strategy=${strategy}`;
      return res({
        email: user.email,
        agents: await desk(user.id),
        model: modelName,
      });
    } catch (e) {
      console.error(
        "Paper desk request failed",
        path,
        e instanceof Error ? e.name : "Error",
      );
      return res(
        { error: "The desk could not complete this request. Retry shortly." },
        503,
      );
    }
  },
};
