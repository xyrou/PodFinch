import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  createAdminSessionToken,
  enforceApiSecurity,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  verifyAdminSessionToken,
} from "@/lib/security";

export async function GET(req: Request) {
  const adminToken = process.env.PODFINCH_ADMIN_TOKEN?.trim() || "";
  if (!adminToken) {
    return NextResponse.json({
      ok: true,
      authEnabled: false,
      authenticated: true,
    });
  }

  const cookieVal = parseCookieHeader(
    req.headers.get("cookie"),
    SESSION_COOKIE_NAME
  );
  const authenticated = verifyAdminSessionToken(cookieVal, adminToken);
  return NextResponse.json({
    ok: true,
    authEnabled: true,
    authenticated,
  });
}

export async function POST(req: Request) {
  const denied = enforceApiSecurity(req, {
    requireSameOrigin: true,
    requireAdmin: false,
  });
  if (denied) return denied;

  const adminToken = process.env.PODFINCH_ADMIN_TOKEN?.trim() || "";
  if (!adminToken) {
    return NextResponse.json({
      ok: true,
      authEnabled: false,
      authenticated: true,
    });
  }

  try {
    const body = (await req.json()) as { token?: string };
    const submitted = (body.token ?? "").trim();

    const expectedBuf = Buffer.from(adminToken, "utf8");
    const submittedBuf = Buffer.from(submitted, "utf8");
    const match =
      expectedBuf.length === submittedBuf.length &&
      crypto.timingSafeEqual(expectedBuf, submittedBuf);

    if (!match) {
      return NextResponse.json(
        { ok: false, error: "Invalid admin token." },
        { status: 401 }
      );
    }

    const sessionToken = createAdminSessionToken(adminToken);
    const isHttps =
      process.env.NEXT_PUBLIC_APP_URL?.trim().startsWith("https://") ?? false;

    const res = NextResponse.json({
      ok: true,
      authEnabled: true,
      authenticated: true,
    });
    res.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 86400,
      secure: isHttps,
    });
    return res;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid login payload." },
      { status: 400 }
    );
  }
}

export async function DELETE(req: Request) {
  const denied = enforceApiSecurity(req, {
    requireSameOrigin: true,
    requireAdmin: false,
  });
  if (denied) return denied;

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
