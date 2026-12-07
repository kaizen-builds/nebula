import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Vercel adds the visitor's country. US users cannot buy (campaign and issuer rule).
export async function GET(req: Request) {
  const country = req.headers.get("x-vercel-ip-country") ?? "unknown";
  return NextResponse.json({ country, blocked: country === "US" });
}
