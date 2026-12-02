import { NextResponse } from "next/server";
import { REFRESH_COOKIE_NAME } from "@/lib/serverAuth";

export const runtime = "nodejs";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(REFRESH_COOKIE_NAME);
  return res;
}
