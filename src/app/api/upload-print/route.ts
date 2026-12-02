import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import {
  getDb,
  getOrderById,
  getOrders,
  recomputeOrderMatchSummary,
} from "@/lib/db";
import { generateProductionPackageForOrder } from "@/lib/production";
import {
  enforceApiSecurity,
  safeErrorMessage,
  sanitizeIdentifier,
  validateUploadedFile,
} from "@/lib/security";

const execFileAsync = promisify(execFile);

export async function POST(req: Request) {
  const denied = enforceApiSecurity(req);
  if (denied) return denied;
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { ok: false, error: "No print/cut file was selected for upload." },
        { status: 400 }
      );
    }

    const checked = await validateUploadedFile(file, "print_master");
    if (!checked.ok) {
      return NextResponse.json(
        { ok: false, error: checked.error },
        { status: 400 }
      );
    }

    const orderIdRaw = formData.get("orderId");
    const orderId =
      typeof orderIdRaw === "string" && orderIdRaw.trim()
        ? orderIdRaw.trim()
        : null;

    const outDir = path.join(process.cwd(), "data", "outputs");
    fs.mkdirSync(outDir, { recursive: true });

    const safeStem = sanitizeIdentifier(
      path.basename(file.name, path.extname(file.name)),
      48
    );
    const savedName = `UPLOAD-${Date.now()}-${safeStem}${checked.ext}`;
    const savedPath = path.join(outDir, savedName);

    fs.writeFileSync(savedPath, checked.buffer);

    if (orderId) {
      const order = getOrderById(orderId);
      if (!order) {
        return NextResponse.json(
          { ok: false, error: `Order not found: ${orderId}` },
          { status: 404 }
        );
      }

      const prodResult = await generateProductionPackageForOrder(orderId, {
        uploadedFilePath: savedPath,
      });

      const d = getDb();
      d.prepare(
        `UPDATE order_items
         SET sku_match_status = 'MANUAL'
         WHERE order_id = ? AND sku_match_status IN ('UNMATCHED', 'SUGGESTED')`
      ).run(orderId);
      recomputeOrderMatchSummary(orderId);

      return NextResponse.json({
        ok: true,
        orderId,
        uploadedFileName: savedName,
        print_file: prodResult.print_file,
        preview_file: prodResult.preview_file,
        receipt_file: prodResult.receipt_file,
        inspection: prodResult,
        orders: getOrders(),
      });
    }

    // Pre-order upload inspection (from ProductStudioModal)
    const productType = String(formData.get("productType") || "WALL_MURAL");
    const widthIn = Number(formData.get("widthIn") || 18);
    const heightIn = Number(formData.get("heightIn") || 12);

    const inspectId = `TMP-${Date.now()}`;
    const inspectPayloadPath = path.join(outDir, `inspect-${inspectId}.json`);
    fs.writeFileSync(
      inspectPayloadPath,
      JSON.stringify({
        mode: "inspect_only",
        order_id: inspectId,
        product_type: productType,
        width_in: widthIn,
        height_in: heightIn,
        uploaded_file_path: savedPath,
      }),
      "utf-8"
    );

    const scriptPath = path.join(
      process.cwd(),
      "scripts",
      "production_engine.py"
    );
    let stdout = "";
    try {
      const execRes = await execFileAsync(
        "python",
        [
          scriptPath,
          "--payload",
          inspectPayloadPath,
          "--out-dir",
          outDir,
          "--mode",
          "inspect_only",
        ],
        { encoding: "utf-8", maxBuffer: 20 * 1024 * 1024 }
      );
      stdout = execRes.stdout;
    } finally {
      try {
        if (fs.existsSync(inspectPayloadPath)) fs.unlinkSync(inspectPayloadPath);
      } catch {
        // ignore temp cleanup error
      }
    }

    const inspection = JSON.parse(stdout.trim());
    return NextResponse.json({
      ok: true,
      uploadedFileName: savedName,
      previewFile: inspection.preview_file,
      previewUrl: `/api/files/${encodeURIComponent(inspection.preview_file)}`,
      inspection,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "Upload inspection failed.") },
      { status: 500 }
    );
  }
}
