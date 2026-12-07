import { NextResponse } from "next/server";
import { endLoginSession } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST() {
  await endLoginSession();
  return NextResponse.json({ ok: true });
}
