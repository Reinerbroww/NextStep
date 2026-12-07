import { NextResponse } from "next/server";
import { upsertSession, latestSession, upsertHistory } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(req: Request) {
  let sessionKey: string;
  let flow: unknown;
  try {
    const body = await req.json();
    sessionKey = typeof body?.sessionKey === "string" ? body.sessionKey : "";
    flow = body?.flow;
  } catch {
    return NextResponse.json(
      { error: "Invalid request body." },
      { status: 400 },
    );
  }

  if (!sessionKey || sessionKey.length > 100 || !flow) {
    return NextResponse.json(
      { error: "sessionKey and flow are required." },
      { status: 400 },
    );
  }

  try {
    // Guests can save too (no account needed); signed-in users own their rows.
    const user = await getCurrentUser();
    const userId = user?.id ?? null;
    const saved = await upsertSession(sessionKey, flow, userId);
    if (!saved) {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }
    await upsertHistory(sessionKey, flow, userId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Saving failed." },
      { status: 503 },
    );
  }
}

// ?key= loads that session if it is unowned or the caller's own; otherwise
// a signed-in user gets their most recent session and a guest gets nothing.
export async function GET(req: Request) {
  const key = new URL(req.url).searchParams.get("key") ?? undefined;
  try {
    const user = await getCurrentUser();
    const row = await latestSession(key, user?.id ?? null);
    return NextResponse.json(
      row ?? { sessionKey: null, flow: null },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Loading failed." },
      { status: 503 },
    );
  }
}
