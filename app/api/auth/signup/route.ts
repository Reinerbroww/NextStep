import { NextResponse } from "next/server";
import {
  createUser,
  isValidEmail,
  MIN_PASSWORD_LENGTH,
  normalizeEmail,
  startLoginSession,
} from "@/lib/auth";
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
  const rawName = typeof body?.name === "string" ? body.name.trim() : "";
  const name = rawName ? rawName.slice(0, 100) : null;
  const guestKeys = Array.isArray(body?.guestKeys) ? (body.guestKeys as string[]) : [];

  if (!isValidEmail(email)) {
    return NextResponse.json({ error: "invalid_email" }, { status: 400 });
  }
  if (password.length < MIN_PASSWORD_LENGTH || password.length > 200) {
    return NextResponse.json({ error: "weak_password" }, { status: 400 });
  }

  try {
    const user = await createUser(email, password, name);
    if (!user) {
      return NextResponse.json({ error: "email_taken" }, { status: 409 });
    }
    await startLoginSession(user.id);
    await claimGuestSessions(user.id, guestKeys);
    return NextResponse.json({ user });
  } catch {
    return NextResponse.json({ error: "server_error" }, { status: 503 });
  }
}
