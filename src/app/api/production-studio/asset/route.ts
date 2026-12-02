import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import {
  assertPathWithinDir,
  enforceApiSecurity,
  safeErrorMessage,
} from "@/lib/security";

const MURAL_STUDIO_ROOT =
  process.env.MURAL_STUDIO_ROOT ||
  "D:\\wallpaper automation\\wallpaper-mural-automation";

const MIME_MAP: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
};

export async function GET(req: Request) {
  const denied = enforceApiSecurity(req, {
    requireSameOrigin: false,
    requireAdmin: true,
  });
  if (denied) return denied;

  const url = new URL(req.url);
  const sample = url.searchParams.get("sample");
  const jobId = url.searchParams.get("jobId");
  const file = url.searchParams.get("file");

  try {
    if (sample) {
      const safeSample = path.basename(sample);
      const ext = path.extname(safeSample).toLowerCase();
      const contentType = MIME_MAP[ext];
      if (!contentType) {
        return NextResponse.json({ error: "Invalid image type" }, { status: 403 });
      }
      const samplesDir = path.join(MURAL_STUDIO_ROOT, "public", "style-samples");
      const target = assertPathWithinDir(
        samplesDir,
        path.join(samplesDir, safeSample)
      );
      if (!target || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
        return NextResponse.json({ error: "Sample not found" }, { status: 404 });
      }
      return new NextResponse(fs.readFileSync(target), {
        headers: {
          "Content-Type": contentType,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "public, max-age=3600",
        },
      });
    }

    if (jobId && file) {
      if (!/^[a-zA-Z0-9-]+$/.test(jobId)) {
        return NextResponse.json({ error: "Invalid jobId" }, { status: 400 });
      }
      const jobDir = path.resolve(MURAL_STUDIO_ROOT, "data", "jobs", jobId);
      const resolved = assertPathWithinDir(jobDir, path.resolve(jobDir, file));
      if (
        !resolved ||
        !fs.existsSync(resolved) ||
        !fs.statSync(resolved).isFile()
      ) {
        return NextResponse.json({ error: "Asset not found" }, { status: 404 });
      }
      const ext = path.extname(resolved).toLowerCase();
      const contentType = MIME_MAP[ext];
      if (!contentType) {
        return NextResponse.json(
          { error: "Only image assets may be accessed" },
          { status: 403 }
        );
      }
      return new NextResponse(fs.readFileSync(resolved), {
        headers: {
          "Content-Type": contentType,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "public, max-age=300",
        },
      });
    }

    return NextResponse.json({ error: "Missing parameters" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: safeErrorMessage(err, "Asset lookup failed.") },
      { status: 500 }
    );
  }
}
