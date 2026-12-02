import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE_NAME = "podfinch_session";

const PROTECTED_PREFIXES = [
  "/",
  "/catalog",
  "/orders",
  "/production",
  "/analytics",
  "/admin",
  "/settings",
];

function isProtectedAdminPage(pathname: string): boolean {
  if (
    pathname.startsWith("/shop") ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/_next")
  ) {
    return false;
  }
  if (pathname === "/") return true;
  return PROTECTED_PREFIXES.some(
    (p) => p !== "/" && (pathname === p || pathname.startsWith(`${p}/`))
  );
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyEdgeSessionToken(
  cookieVal: string | undefined,
  adminToken: string
): Promise<boolean> {
  if (!cookieVal) return false;
  const dot = cookieVal.indexOf(".");
  if (dot <= 0) return false;

  const expStr = cookieVal.slice(0, dot);
  const sigHex = cookieVal.slice(dot + 1);
  const expSec = Number(expStr);
  if (!Number.isFinite(expSec) || expSec <= Math.floor(Date.now() / 1000)) {
    return false;
  }

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(adminToken),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign(
    "HMAC",
    key,
    enc.encode(`podfinch-session:${expStr}`)
  );
  const expectedHex = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return constantTimeEqualHex(sigHex.toLowerCase(), expectedHex);
}

export async function proxy(request: NextRequest) {
  const adminToken = process.env.PODFINCH_ADMIN_TOKEN?.trim();
  if (!adminToken) {
    return NextResponse.next();
  }

  const { pathname, search } = request.nextUrl;
  if (!isProtectedAdminPage(pathname)) {
    return NextResponse.next();
  }

  const cookieVal = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const valid = await verifyEdgeSessionToken(cookieVal, adminToken);
  if (valid) {
    return NextResponse.next();
  }

  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|catalog/).*)",
  ],
};
