import { NextResponse } from "next/server";
import { authenticate, normalizeEmail, startLoginSession } from "@/lib/auth";
import { claimGuestSessions } from "@/lib/db";

export const runtime = "nodejs";

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const email = normalizeEmail(body?.email);
  const password = typeof body?.password === "string" ? body.password : "";
  const guestKeys = Array.isArray(body?.guestKeys) ? (body.guestKeys as string[]) : [];

  if (!email || !password || password.length > 200) {
    return NextResponse.json({ error: "invalid_credentials" }, { status: 401 });
  }

  try {
    const user = await authenticate(email, password);
    if (!user) {
      return NextResponse.json({ error: "invalid_credentials" }, { status: 401 });
    }
    await startLoginSession(user.id);
    await claimGuestSessions(user.id, guestKeys);
    return NextResponse.json({ user });
  } catch {
    return NextResponse.json({ error: "server_error" }, { status: 503 });
  }
}
