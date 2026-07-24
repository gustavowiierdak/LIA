import { NextRequest, NextResponse } from "next/server";

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const baseUrl = process.env.INTERNAL_API_URL ?? "http://127.0.0.1:3001";
  const upstream = `${baseUrl.replace(/\/$/, "")}/portal/${path.join("/")}${request.nextUrl.search}`;
  const headers = new Headers();
  const authorization = request.headers.get("authorization");
  if (authorization) headers.set("authorization", authorization);
  if (request.headers.get("content-type")) headers.set("content-type", request.headers.get("content-type")!);
  const response = await fetch(upstream, { method: request.method, headers, body: request.method === "GET" ? undefined : await request.text(), cache: "no-store" });
  return new NextResponse(await response.text(), { status: response.status, headers: { "content-type": response.headers.get("content-type") ?? "application/json" } });
}

export const GET = (request: NextRequest, context: { params: Promise<{ path: string[] }> }) => proxy(request, context);
export const POST = (request: NextRequest, context: { params: Promise<{ path: string[] }> }) => proxy(request, context);
export const PATCH = (request: NextRequest, context: { params: Promise<{ path: string[] }> }) => proxy(request, context);
export const dynamic = "force-dynamic";
