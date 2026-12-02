import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import {
  assertPathWithinDir,
  enforceApiSecurity,
  sanitizeHeaderFilename,
} from "@/lib/security";

const ALLOWED_MIME_MAP: Record<string, string> = {
  ".pdf": "application/pdf",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

export async function GET(
  req: Request,
  context: { params: Promise<{ filename: string }> }
) {
  const denied = enforceApiSecurity(req, {
    requireSameOrigin: false,
    requireAdmin: true,
  });
  if (denied) return denied;

  const { filename } = await context.params;
  const safeName = sanitizeHeaderFilename(path.basename(filename));
  const ext = path.extname(safeName).toLowerCase();

  const contentType = ALLOWED_MIME_MAP[ext];
  if (!contentType) {
    return NextResponse.json(
      { error: "Access to this file type is not permitted." },
      { status: 403 }
    );
  }

  const outDir = path.join(process.cwd(), "data", "outputs");
  const filePath = assertPathWithinDir(outDir, path.join(outDir, safeName));

  if (!filePath || !fs.existsSync(filePath)) {
    return NextResponse.json(
      { error: `File not found: ${safeName}` },
      { status: 404 }
    );
  }

  const stat = fs.statSync(filePath);
  if (!stat.isFile()) {
    return NextResponse.json(
      { error: `Not a file: ${safeName}` },
      { status: 404 }
    );
  }

  const url = new URL(req.url);
  const download = url.searchParams.get("download") === "1";

  const nodeStream = fs.createReadStream(filePath);
  const webStream = Readable.toWeb(nodeStream) as unknown as BodyInit;
  return new NextResponse(webStream, {
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(stat.size),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}
