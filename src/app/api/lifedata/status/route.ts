import { createHash, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { auth } from "@/auth";
import { getDb, schema } from "@/db";
import { LifeDataTablesMissing, lifeDataViews, recordLifeDataReport } from "@/db/lifeData";
import { parseReport } from "@/lib/lifeData";

export const dynamic = "force-dynamic";

const digest = (s: string) => createHash("sha256").update(s).digest();

/** The Mac's shared secret, compared in constant time. */
function authorised(request: Request, secret: string): boolean {
  const header = request.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  return given.length > 0 && timingSafeEqual(digest(given), digest(secret));
}

/**
 * The Mac reports here after every Life data check (scripts/lifedata.mjs
 * --live): which finished sessions are in Gym-bro.md, or why nothing could be
 * written. Not a user request: it carries LIFEDATA_STATUS_TOKEN, and without
 * that variable on the server the endpoint doesn't exist.
 */
export async function POST(request: Request) {
  const secret = process.env.LIFEDATA_STATUS_TOKEN?.trim();
  if (!secret) return new Response("not found", { status: 404 });
  if (!authorised(request, secret)) return new Response("unauthorised", { status: 401 });

  const report = parseReport(await request.json().catch(() => null));
  if (!report) return Response.json({ error: "not a Life data report" }, { status: 400 });
  try {
    const { sessions } = await recordLifeDataReport(report);
    return Response.json({ ok: true, sessions });
  } catch (e) {
    if (e instanceof LifeDataTablesMissing) {
      return Response.json({ error: e.message }, { status: 503 });
    }
    console.error("[lifedata] report failed:", e);
    return Response.json({ error: "could not save the report" }, { status: 500 });
  }
}

/**
 * The line for one of the signed-in user's sessions — what the session page
 * asks for while it waits for the Mac. `{ view: null }` when there is nothing
 * to say.
 */
export async function GET(request: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return Response.json({ view: null }, { status: 401 });
  const id = new URL(request.url).searchParams.get("session") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ view: null }, { status: 400 });

  const db = await getDb();
  const row = await db.query.sessions.findFirst({
    where: and(eq(schema.sessions.id, id), eq(schema.sessions.userId, userId)),
  });
  if (!row) return Response.json({ view: null }, { status: 404 });
  const views = await lifeDataViews(userId, [row]);
  return Response.json(
    { view: views.get(row.id) ?? null },
    { headers: { "cache-control": "no-store" } },
  );
}
