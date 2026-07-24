import { NextResponse } from "next/server";

const internalApiUrl = process.env.INTERNAL_API_URL ?? "http://127.0.0.1:3001";

export async function POST(request: Request) {
  try {
    const response = await fetch(`${internalApiUrl}/admin/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: await request.text(),
      cache: "no-store",
    });

    const body = await response.text();
    return new NextResponse(body, {
      status: response.status,
      headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
    });
  } catch {
    return NextResponse.json({ message: "API administrativa indisponível." }, { status: 503 });
  }
}
