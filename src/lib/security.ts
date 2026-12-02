import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { sanitizeNextRedirect } from "./redirect";

export { sanitizeNextRedirect };
export const SESSION_COOKIE_NAME = "podfinch_session";
const SESSION_TTL_SECONDS = 7 * 86400;

const KEY_FILE_PATH = path.join(process.cwd(), "data", ".podfinch-master.key");
const ENC_PREFIX = "enc:v1:";

let cachedMasterKey: Buffer | null = null;

export function getMasterEncryptionKey(): Buffer {
  const envSecret = process.env.PODFINCH_ENCRYPTION_KEY?.trim();
  if (envSecret) {
    return crypto.createHash("sha256").update(envSecret, "utf8").digest();
  }
  if (cachedMasterKey) {
    return cachedMasterKey;
  }

  fs.mkdirSync(path.dirname(KEY_FILE_PATH), { recursive: true });
  if (fs.existsSync(KEY_FILE_PATH)) {
    const rawHex = fs.readFileSync(KEY_FILE_PATH, "utf8").trim();
    if (/^[0-9a-fA-F]{64}$/.test(rawHex)) {
      cachedMasterKey = Buffer.from(rawHex, "hex");
      return cachedMasterKey;
    }
  }

  const newKey = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE_PATH, newKey.toString("hex"), {
    encoding: "utf8",
    mode: 0o600,
  });
  cachedMasterKey = newKey;
  return cachedMasterKey;
}

export function encryptSecret(plain: string): string {
  const trimmed = (plain ?? "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith(ENC_PREFIX)) return trimmed;

  const key = getMasterEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(trimmed, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSecret(stored: string): string {
  const val = (stored ?? "").trim();
  if (!val) return "";
  if (!val.startsWith(ENC_PREFIX)) return val;

  try {
    const parts = val.slice(ENC_PREFIX.length).split(":");
    if (parts.length !== 3) return "";
    const [ivHex, tagHex, dataHex] = parts;
    const key = getMasterEncryptionKey();
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(ivHex, "hex")
    );
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, "hex")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    return "";
  }
}

export function enforceApiSecurity(
  req: Request,
  options?: {
    requireSameOrigin?: boolean;
    requireAdmin?: boolean;
  }
): NextResponse | null {
  const isMutation = !["GET", "HEAD", "OPTIONS"].includes(
    req.method.toUpperCase()
  );
  const requireSameOrigin = options?.requireSameOrigin ?? isMutation;
  const requireAdmin = options?.requireAdmin ?? true;

  const secFetchSite = req.headers.get("sec-fetch-site")?.toLowerCase();
  if (requireSameOrigin && secFetchSite === "cross-site") {
    return NextResponse.json(
      { ok: false, error: "Cross-site requests are not permitted." },
      { status: 403 }
    );
  }

  if (requireSameOrigin) {
    const originHeader = req.headers.get("origin");
    if (originHeader) {
      try {
        const originHost = new URL(originHeader).host.toLowerCase();
        const requestHost = (
          req.headers.get("x-forwarded-host") ||
          req.headers.get("host") ||
          new URL(req.url).host
        ).toLowerCase();
        if (originHost !== requestHost) {
          return NextResponse.json(
            { ok: false, error: "Origin mismatch rejected." },
            { status: 403 }
          );
        }
      } catch {
        return NextResponse.json(
          { ok: false, error: "Invalid Origin header." },
          { status: 403 }
        );
      }
    }
  }

  const adminToken = process.env.PODFINCH_ADMIN_TOKEN?.trim();
  if (requireAdmin && adminToken) {
    const authHeader = req.headers.get("authorization") || "";
    const bearer = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
    const customToken = req.headers.get("x-podfinch-token")?.trim() || "";
    const provided = bearer || customToken;

    const expectedBuf = Buffer.from(adminToken, "utf8");
    const providedBuf = Buffer.from(provided, "utf8");
    const headerValid =
      expectedBuf.length === providedBuf.length &&
      crypto.timingSafeEqual(expectedBuf, providedBuf);

    const sessionCookie = parseCookieHeader(
      req.headers.get("cookie"),
      SESSION_COOKIE_NAME
    );
    const sessionValid = verifyAdminSessionToken(sessionCookie, adminToken);

    if (!headerValid && !sessionValid) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized: valid admin token required." },
        { status: 401 }
      );
    }
  }

  return null;
}

export type UploadKind = "preview" | "print_master" | "csv";

const UPLOAD_RULES: Record<
  UploadKind,
  { exts: readonly string[]; maxBytes: number; label: string }
> = {
  preview: {
    exts: [".jpg", ".jpeg", ".png", ".webp"],
    maxBytes: 15 * 1024 * 1024,
    label: "Preview image (.jpg, .png, .webp, max 15 MB)",
  },
  print_master: {
    exts: [".tif", ".tiff", ".pdf", ".png", ".jpg", ".jpeg", ".webp"],
    maxBytes: 750 * 1024 * 1024,
    label: "Print/cut artwork (.tif, .tiff, .pdf, .png, .jpg, .webp, max 750 MB)",
  },
  csv: {
    exts: [".csv", ".txt"],
    maxBytes: 10 * 1024 * 1024,
    label: "CSV file (.csv, .txt, max 10 MB)",
  },
};

function matchesMagicBytes(buf: Buffer, ext: string): boolean {
  if (buf.length < 4) return false;
  if (ext === ".jpg" || ext === ".jpeg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (ext === ".png") {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (ext === ".webp") {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (ext === ".tif" || ext === ".tiff") {
    const le =
      buf[0] === 0x49 &&
      buf[1] === 0x49 &&
      (buf[2] === 0x2a || buf[2] === 0x2b) &&
      buf[3] === 0x00;
    const be =
      buf[0] === 0x4d &&
      buf[1] === 0x4d &&
      buf[2] === 0x00 &&
      (buf[3] === 0x2a || buf[3] === 0x2b);
    return le || be;
  }
  if (ext === ".pdf") {
    return buf.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  return true;
}

export async function validateUploadedFile(
  file: File,
  kind: UploadKind
): Promise<
  | { ok: true; ext: string; buffer: Buffer }
  | { ok: false; error: string }
> {
  const rule = UPLOAD_RULES[kind];
  if (file.size <= 0) {
    return { ok: false, error: "Uploaded file is empty." };
  }
  if (file.size > rule.maxBytes) {
    return {
      ok: false,
      error: `File exceeds maximum allowed size for ${rule.label}.`,
    };
  }

  const ext = path.extname(path.basename(file.name)).toLowerCase();
  if (!rule.exts.includes(ext)) {
    return {
      ok: false,
      error: `Unsupported file extension "${ext || "(none)"}". Allowed: ${rule.label}.`,
    };
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (kind !== "csv" && !matchesMagicBytes(buffer, ext)) {
    return {
      ok: false,
      error: `File signature does not match extension ${ext}.`,
    };
  }

  return { ok: true, ext, buffer };
}

export function sanitizeIdentifier(raw: string, maxLen = 40): string {
  const clean = (raw ?? "")
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .slice(0, maxLen);
  return clean || `ID_${Date.now()}`;
}

export function sanitizeHeaderFilename(name: string): string {
  const base = path.basename(name).replace(/[\r\n"\\/:*?<>|]/g, "_");
  return base || "download";
}

export function assertPathWithinDir(
  baseDir: string,
  targetPath: string
): string | null {
  const resolvedBase = fs.existsSync(baseDir)
    ? fs.realpathSync(baseDir)
    : path.resolve(baseDir);
  const resolvedTarget = fs.existsSync(targetPath)
    ? fs.realpathSync(targetPath)
    : path.resolve(targetPath);

  const cmpBase =
    process.platform === "win32" ? resolvedBase.toLowerCase() : resolvedBase;
  const cmpTarget =
    process.platform === "win32"
      ? resolvedTarget.toLowerCase()
      : resolvedTarget;

  if (
    cmpTarget !== cmpBase &&
    !cmpTarget.startsWith(cmpBase + path.sep)
  ) {
    return null;
  }
  return resolvedTarget;
}

export function safeErrorMessage(
  err: unknown,
  fallback = "Operation failed."
): string {
  console.error("[PodFinch Error]", err);
  if (!(err instanceof Error)) return fallback;
  const firstLine = err.message.split(/\r?\n/)[0]?.trim() || fallback;
  // Strip local filesystem paths before exposing error messages to HTTP clients
  if (/[A-Za-z]:\\|\/(Users|home|var|tmp|app|srv)\//i.test(firstLine)) {
    return fallback;
  }
  return firstLine.slice(0, 220);
}

export function createAdminSessionToken(
  adminToken: string,
  ttlSeconds = SESSION_TTL_SECONDS
): string {
  const expSec = Math.floor(Date.now() / 1000) + Math.max(60, Math.floor(ttlSeconds));
  const sigHex = crypto
    .createHmac("sha256", Buffer.from(adminToken, "utf8"))
    .update(`podfinch-session:${expSec}`)
    .digest("hex");
  return `${expSec}.${sigHex}`;
}

export function verifyAdminSessionToken(
  cookieVal: string | undefined,
  adminToken: string
): boolean {
  if (!cookieVal || !adminToken) return false;
  const dot = cookieVal.indexOf(".");
  if (dot <= 0) return false;

  const expStr = cookieVal.slice(0, dot);
  const sigHex = cookieVal.slice(dot + 1).toLowerCase();
  if (!/^\d+$/.test(expStr) || !/^[0-9a-f]{64}$/.test(sigHex)) {
    return false;
  }

  const expSec = Number(expStr);
  if (!Number.isFinite(expSec) || expSec <= Math.floor(Date.now() / 1000)) {
    return false;
  }

  const expectedHex = crypto
    .createHmac("sha256", Buffer.from(adminToken, "utf8"))
    .update(`podfinch-session:${expStr}`)
    .digest("hex");

  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const providedBuf = Buffer.from(sigHex, "utf8");
  return (
    expectedBuf.length === providedBuf.length &&
    crypto.timingSafeEqual(expectedBuf, providedBuf)
  );
}

export function parseCookieHeader(
  cookieHeader: string | null | undefined,
  name: string
): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      const rawVal = part.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return undefined;
}
