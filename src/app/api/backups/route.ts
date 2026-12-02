import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { enforceApiSecurity, safeErrorMessage } from "@/lib/security";

function listBackups(): { filename: string; sizeKb: number; createdAt: number }[] {
  const backupDir = path.join(process.cwd(), "data", "backups");
  if (!fs.existsSync(backupDir)) return [];
  return fs
    .readdirSync(backupDir)
    .filter((f) => f.endsWith(".db"))
    .map((f) => {
      const full = path.join(backupDir, f);
      const stat = fs.statSync(full);
      return {
        filename: f,
        sizeKb: Math.round(stat.size / 1024),
        createdAt: Math.floor(stat.mtimeMs / 1000),
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function GET(req: Request) {
  const denied = enforceApiSecurity(req, {
    requireSameOrigin: false,
    requireAdmin: true,
  });
  if (denied) return denied;

  return NextResponse.json({
    ok: true,
    backups: listBackups(),
  });
}

export async function POST(req: Request) {
  const denied = enforceApiSecurity(req);
  if (denied) return denied;

  try {
    const backupDir = path.join(process.cwd(), "data", "backups");
    fs.mkdirSync(backupDir, { recursive: true });

    const ts = new Date()
      .toISOString()
      .replace(/[:.]/g, "-")
      .replace("T", "_")
      .slice(0, 19);
    const filename = `kayrapod-backup-${ts}-${Date.now().toString().slice(-4)}.db`;
    const destPath = path.join(backupDir, filename);
    const sqlSafePath = destPath.replace(/'/g, "''");

    const d = getDb();
    d.exec(`VACUUM INTO '${sqlSafePath}'`);

    const all = listBackups();
    // Retain the 10 most recent snapshots
    for (const stale of all.slice(10)) {
      try {
        fs.unlinkSync(path.join(backupDir, path.basename(stale.filename)));
      } catch {
        // ignore prune error
      }
    }

    const updated = listBackups();
    return NextResponse.json({
      ok: true,
      backup: updated[0] ?? null,
      backups: updated,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "Database backup failed.") },
      { status: 500 }
    );
  }
}
