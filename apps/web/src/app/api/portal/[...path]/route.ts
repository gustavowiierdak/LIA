import { NextRequest, NextResponse } from "next/server";

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const route = path.join("/");
  const secure = request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
  const origin = request.headers.get("origin");
  const expectedOrigin = `${secure ? "https" : "http"}://${request.headers.get("x-forwarded-host") ?? request.headers.get("host")}`;
  if (request.method !== "GET" && origin && origin !== expectedOrigin && origin !== request.nextUrl.origin) {
    return NextResponse.json({ message: "Origem não autorizada." }, { status: 403 });
  }
  if (route === "auth/logout" && request.method === "POST") {
    const result = NextResponse.json({ ok: true });
    result.cookies.set("lia_portal", "", { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 0 });
    return result;
  }
  const baseUrl = process.env.INTERNAL_API_URL ?? "http://127.0.0.1:3001";
  const upstream = `${baseUrl.replace(/\/$/, "")}/portal/${path.join("/")}${request.nextUrl.search}`;
  const headers = new Headers();
  const token = request.cookies.get("lia_portal")?.value;
  const authorization = token ? `Bearer ${token}` : request.headers.get("authorization");
  if (authorization) headers.set("authorization", authorization);
  if (request.headers.get("content-type")) headers.set("content-type", request.headers.get("content-type")!);
  try {
    const response = await fetch(upstream, { method: request.method, headers, body: request.method === "GET" ? undefined : await request.text(), cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (response.ok && ["auth/login", "auth/register", "auth/redeem", "auth/dev-login"].includes(route)) {
      const { accessToken, ...payload } = await response.json();
      const result = NextResponse.json(payload, { status: response.status, headers: { "cache-control": "no-store" } });
      result.cookies.set("lia_portal", accessToken, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 7 * 86400 });
      return result;
    }
    return new NextResponse(await response.text(), { status: response.status, headers: { "content-type": response.headers.get("content-type") ?? "application/json", "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Não foi possível conectar à LIA. Tente novamente em instantes." }, { status: 503 });
  }
}

export const GET = (request: NextRequest, context: { params: Promise<{ path: string[] }> }) => proxy(request, context);
export const POST = (request: NextRequest, context: { params: Promise<{ path: string[] }> }) => proxy(request, context);
export const PATCH = (request: NextRequest, context: { params: Promise<{ path: string[] }> }) => proxy(request, context);
export const dynamic = "force-dynamic";
