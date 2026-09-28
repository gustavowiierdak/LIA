import { NextRequest, NextResponse } from "next/server";

const supportedProviders = new Set(["meta", "evolution", "telegram", "stripe"]);

async function proxy(request: NextRequest, context: { params: Promise<{ provider: string }> }) {
  const { provider } = await context.params;
  if (!supportedProviders.has(provider)) return NextResponse.json({ message: "Webhook não encontrado." }, { status: 404 });

  const apiUrl = process.env.INTERNAL_API_URL ?? "http://127.0.0.1:3001";
  const target = `${apiUrl.replace(/\/$/, "")}/webhooks/${provider}${request.nextUrl.search}`;
  const headers = new Headers();
  for (const name of ["content-type", "authorization", "x-hub-signature-256", "x-telegram-bot-api-secret-token", "apikey", "stripe-signature"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const response = await fetch(target, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer(),
    cache: "no-store",
  });
  return new NextResponse(await response.arrayBuffer(), {
    status: response.status,
    headers: { "content-type": response.headers.get("content-type") ?? "application/json" },
  });
}

export const GET = (request: NextRequest, context: { params: Promise<{ provider: string }> }) => proxy(request, context);
export const POST = (request: NextRequest, context: { params: Promise<{ provider: string }> }) => proxy(request, context);
export const dynamic = "force-dynamic";
