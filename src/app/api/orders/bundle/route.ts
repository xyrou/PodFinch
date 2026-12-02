import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { Readable } from "node:stream";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { getOrderById, type OrderRecord } from "@/lib/db";
import {
  assertPathWithinDir,
  enforceApiSecurity,
  safeErrorMessage,
  sanitizeHeaderFilename,
  sanitizeIdentifier,
} from "@/lib/security";

const execFileAsync = promisify(execFile);

function buildOrderManifestText(ord: OrderRecord): string {
  const lines = [
    `Order ID: ${ord.id}`,
    `Order Number: #${ord.order_number}`,
    `Channel: ${ord.source_channel}`,
    `Shop: ${ord.shop_name}`,
    `Order Date: ${ord.order_date}`,
    `Ship By: ${ord.ship_by_date}`,
    `Stage: ${ord.stage}`,
    `Payment: ${ord.payment_status} (${ord.payment_method})`,
    `Total USD: $${ord.total_usd.toFixed(2)} (Total Qty: ${ord.quantity} | Items: ${ord.item_count ?? 1})`,
    "",
    `Buyer: ${ord.buyer_name} (${ord.buyer_email})`,
    `Ship To: ${ord.shipping_name}`,
    `Address: ${ord.shipping_street1}, ${ord.shipping_city}, ${ord.shipping_state} ${ord.shipping_zip}, ${ord.shipping_country}`,
    "",
    `SKU Match Status: ${ord.sku_match_status ?? "EXACT"}`,
  ];

  const items = ord.items ?? [];
  if (items.length > 0) {
    lines.push("", `--- ORDER ITEMS (${items.length}) ---`);
    for (const it of items) {
      lines.push(
        `Item #${it.item_index}: ${it.item_title} (${it.product_type}) [${it.sku_match_status}]`,
        `  SKU: ${it.ordered_sku || "-"} -> Variant: ${it.variant_sku || "-"} | Facility: ${it.facility}`,
        `  Material: ${it.material} | Qty: ${it.quantity} | Size: ${it.is_sample === 1 ? 'Sample 20" x 15"' : `${it.prod_w_in}" x ${it.prod_h_in}" (${it.rolls_count} panel(s))`}`,
        `  Personalization: ${it.personalization_text || "None"} | Print File: ${it.print_file || "Pending"}`
      );
    }
  } else {
    lines.push(
      `Product: ${ord.item_title} (${ord.product_type})`,
      `Material: ${ord.material}`,
      `Customer Dimensions: ${ord.customer_w_in}" x ${ord.customer_h_in}"`,
      `Production Dimensions: ${ord.is_sample === 1 ? 'Sample 20" x 15"' : `${ord.prod_w_in}" x ${ord.prod_h_in}" (${ord.rolls_count} panel(s))`}`,
      `Personalization: ${ord.personalization_text || "None"}`
    );
  }

  const shipments = ord.shipments ?? [];
  if (shipments.length > 0) {
    lines.push("", `--- SHIPMENTS (${shipments.length}) ---`);
    for (const s of shipments) {
      lines.push(
        `Shipment (${s.facility}): ${s.carrier || "UPS"} | Tracking: ${s.tracking_number || "Pending"} | Label: ${s.label_file || "-"}`
      );
    }
  } else {
    lines.push(
      "",
      `Tracking: ${ord.tracking_number || "Not created"} (${ord.carrier || "-"})`
    );
  }

  lines.push(`Operator Notes: ${ord.operator_notes || "None"}`);
  return lines.join("\n");
}

async function buildAndStreamZip(orderIds: string[], downloadName: string) {
  const outDir = path.join(process.cwd(), "data", "outputs");
  const tmpDir = path.join(outDir, ".tmp");
  fs.mkdirSync(tmpDir, { recursive: true });

  const entries: {
    folder_name: string;
    manifest_text: string;
    files: { src_path: string; arc_name: string }[];
  }[] = [];

  let totalAttachedFiles = 0;
  for (const rawId of orderIds) {
    const ord = getOrderById(rawId);
    if (!ord) continue;

    const candidates = [
      ord.print_file,
      ord.raster_file,
      ord.receipt_file,
      ord.label_file,
      ord.preview_file,
      ...(ord.items ?? []).flatMap((it) => [
        it.print_file,
        it.raster_file,
        it.preview_file,
      ]),
      ...(ord.shipments ?? []).map((s) => s.label_file),
    ].filter((f): f is string => Boolean(f));

    const files: { src_path: string; arc_name: string }[] = [];
    const seen = new Set<string>();
    for (const fname of candidates) {
      const safe = path.basename(fname);
      if (seen.has(safe)) continue;
      seen.add(safe);
      const full = assertPathWithinDir(outDir, path.join(outDir, safe));
      if (full && fs.existsSync(full) && fs.statSync(full).isFile()) {
        files.push({ src_path: full, arc_name: safe });
        totalAttachedFiles++;
      }
    }

    if (files.length > 0) {
      entries.push({
        folder_name: `order-${sanitizeIdentifier(ord.order_number || ord.id, 36)}`,
        manifest_text: buildOrderManifestText(ord),
        files,
      });
    }
  }

  if (entries.length === 0 || totalAttachedFiles === 0) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "None of the selected orders have generated print, receipt, or label files yet.",
      },
      { status: 400 }
    );
  }

  const stamp = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;
  const manifestPath = path.join(tmpDir, `manifest-${stamp}.json`);
  const zipPath = path.join(tmpDir, `bundle-${stamp}.zip`);
  fs.writeFileSync(manifestPath, JSON.stringify(entries), "utf-8");

  const cleanupTemp = () => {
    for (const p of [manifestPath, zipPath]) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore cleanup error
      }
    }
  };

  try {
    const scriptPath = path.join(
      process.cwd(),
      "scripts",
      "create_bundle_zip.py"
    );
    await execFileAsync(
      "python",
      [scriptPath, "--manifest", manifestPath, "--out-zip", zipPath],
      { encoding: "utf-8", maxBuffer: 10 * 1024 * 1024 }
    );

    const stat = fs.statSync(zipPath);
    const stream = fs.createReadStream(zipPath);
    stream.on("close", cleanupTemp);
    stream.on("error", cleanupTemp);

    const safeDownload = sanitizeHeaderFilename(downloadName);
    const webStream = Readable.toWeb(stream) as unknown as BodyInit;
    return new NextResponse(webStream, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Length": String(stat.size),
        "Content-Disposition": `attachment; filename="${safeDownload}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    cleanupTemp();
    throw err;
  }
}

export async function GET(req: Request) {
  const denied = enforceApiSecurity(req, {
    requireSameOrigin: req.headers.get("sec-fetch-site")?.toLowerCase() === "cross-site",
    requireAdmin: true,
  });
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const orderId = url.searchParams.get("orderId")?.trim();
    if (!orderId) {
      return NextResponse.json(
        { ok: false, error: "orderId query parameter is required." },
        { status: 400 }
      );
    }

    const ord = getOrderById(orderId);
    if (!ord) {
      return NextResponse.json(
        { ok: false, error: `Order not found: ${orderId}` },
        { status: 404 }
      );
    }

    const safeNum = sanitizeIdentifier(ord.order_number || ord.id, 36);
    return await buildAndStreamZip([ord.id], `podfinch-order-${safeNum}.zip`);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "Failed to build ZIP bundle.") },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const denied = enforceApiSecurity(req, {
    requireSameOrigin: true,
    requireAdmin: true,
  });
  if (denied) return denied;
  try {
    const body = (await req.json()) as { orderIds?: string[] };
    const orderIds = Array.isArray(body.orderIds)
      ? body.orderIds.filter((id) => typeof id === "string" && id.trim())
      : [];

    if (orderIds.length === 0) {
      return NextResponse.json(
        { ok: false, error: "orderIds array is required." },
        { status: 400 }
      );
    }
    if (orderIds.length > 25) {
      return NextResponse.json(
        { ok: false, error: "Maximum 25 orders allowed per ZIP bundle." },
        { status: 400 }
      );
    }

    return await buildAndStreamZip(
      orderIds,
      `podfinch-orders-bundle-${orderIds.length}.zip`
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "Failed to build ZIP bundle.") },
      { status: 500 }
    );
  }
}
