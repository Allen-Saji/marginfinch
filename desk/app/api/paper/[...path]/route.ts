import { NextRequest, NextResponse } from "next/server";
import { managedAuth, paperApi, sessionName } from "../../../../lib/paper";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "cache-control": "no-store" } });
type Context = { params: Promise<{ path: string[] }> };
async function forward(req: NextRequest, ctx: Context) {
  const path = (await ctx.params).path.join("/");
  if (
    req.method === "POST" &&
    req.headers.get("origin") !== new URL(req.url).origin
  )
    return json({ error: "Origin mismatch." }, 403);
  const session = req.cookies.get(sessionName);
  const headers: Record<string, string> = {};
  if (session) headers.cookie = sessionName + "=" + session.value;
  try {
    if (
      ["signup", "signin", "signout"].includes(path) &&
      req.method === "POST"
    ) {
      let data: Record<string, string> = {};
      if (path !== "signout") {
        if (
          !req.headers.get("content-type")?.includes("application/json") ||
          Number(req.headers.get("content-length") ?? 0) > 4096
        )
          return json({ error: "Invalid sign-in request." }, 400);
        const raw = await req.text();
        if (raw.length > 4096)
          return json({ error: "Invalid sign-in request." }, 400);
        const input = JSON.parse(raw);
        if (
          typeof input.email !== "string" ||
          typeof input.password !== "string" ||
          input.email.length > 254 ||
          input.password.length > 128
        )
          return json({ error: "Check your email and password." }, 400);
        data = { email: input.email.trim(), password: input.password };
        if (path === "signup") data.name = "Marginfinch member";
      }
      const dest =
        path === "signup"
          ? "/sign-up/email"
          : path === "signin"
            ? "/sign-in/email"
            : "/sign-out";
      const r = await fetch(managedAuth + dest, {
        method: "POST",
        headers: {
          ...headers,
          "content-type": "application/json",
          origin: "https://marginfinch.vercel.app",
        },
        body: JSON.stringify(data),
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok)
        return json(
          {
            error:
              r.status === 429
                ? "Too many attempts. Try again shortly."
                : path === "signup"
                  ? "Could not create this account. Try signing in if you already registered."
                  : "Sign-in failed. Check your email and password.",
          },
          r.status,
        );
      const result = json({ ok: true });
      if (path === "signout")
        result.cookies.set(sessionName, "", {
          secure: true,
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          maxAge: 0,
        });
      else {
        const line = r.headers
          .getSetCookie()
          .find((c) => c.startsWith(sessionName + "="));
        if (!line)
          return json({ error: "Session unavailable. Try signing in." }, 401);
        const value = line.slice(sessionName.length + 1).split(";")[0];
        result.cookies.set(sessionName, value, {
          httpOnly: true,
          secure: true,
          sameSite: "lax",
          path: "/",
          maxAge: 60 * 60 * 24 * 7,
        });
      }
      return result;
    }
    const allowed =
      req.method === "GET"
        ? path === "me"
        : /^agents\/(trend|reversion)\/(run|schedule|pause)$/.test(path);
    if (!allowed) return json({ error: "Unknown route." }, 404);
    if (!session) return json({ error: "Sign in to continue." }, 401);
    const r = await fetch(paperApi + "/" + path, {
      method: req.method,
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(50000),
    });
    return json(await r.json(), r.status);
  } catch {
    return json(
      { error: "Service unavailable. Please try again shortly." },
      503,
    );
  }
}
export const GET = forward;
export const POST = forward;
