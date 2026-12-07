import { NextResponse } from "next/server";
import { listHistory, clearHistory } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";

export const maxDuration = 60;
export const runtime = "nodejs";

// History belongs to an account: guests get 401 and are asked to sign in.
export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "auth_required" }, { status: 401 });
    }
    const entries = await listHistory(user.id);
    return NextResponse.json({ entries });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Loading history failed." },
      { status: 503 },
    );
  }
}

export async function DELETE() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "auth_required" }, { status: 401 });
    }
    await clearHistory(user.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Clearing history failed." },
      { status: 503 },
    );
  }
}
