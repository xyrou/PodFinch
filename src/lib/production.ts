import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { getDb, getOrderById, getProductByIdOrSlug } from "./db";
import { assertPathWithinDir, sanitizeIdentifier } from "./security";

const execFileAsync = promisify(execFile);

function resolveMasterPath(
  candidatePath: string | undefined,
  fallbackPath: string
): string {
  if (candidatePath) {
    if (fs.existsSync(candidatePath)) return candidatePath;
    const normalized = candidatePath.replace(/\\/g, "/");
    const idx = normalized.indexOf("/data/masters/");
    if (idx !== -1) {
      const remapped = path.join(process.cwd(), normalized.slice(idx + 1));
      if (fs.existsSync(remapped)) return remapped;
    }
  }
  return fallbackPath;
}

export interface ProductionRunResult {
  ok: boolean;
  order_id: string;
  print_file: string;
  raster_file?: string;
  preview_file: string;
  receipt_file: string;
  prod_w_in: number;
  prod_h_in: number;
  rolls?: number;
  actual_px: [number, number];
  target_ppi: number;
  file_size_mb: number;
  elapsed_sec: number;
  node_count?: number;
  cut_contour_layer?: string;
  saturation_boost?: string;
  has_cut_contour?: boolean;
  ocg_layers?: string[];
  source_mode?: string;
}

export async function generateProductionPackageForOrder(
  orderId: string,
  options?: {
    fullRes?: boolean;
    customMasterPath?: string;
    uploadedFilePath?: string;
    revision?: string;
    renderNameBanner?: boolean;
  }
): Promise<ProductionRunResult> {
  const order = getOrderById(orderId);
  if (!order) {
    throw new Error(`Order not found: ${orderId}`);
  }

  const orderItems = order.items ?? [];
  if (
    !options?.uploadedFilePath &&
    orderItems.some(
      (it) =>
        it.sku_match_status === "UNMATCHED" ||
        it.sku_match_status === "SUGGESTED" ||
        !it.product_id
    )
  ) {
    throw new Error(
      "SKU_MATCH_LOCKED: Production locked — confirm or link all unmatched/suggested SKU items before generating print files."
    );
  }

  const outDir = path.join(process.cwd(), "data", "outputs");
  fs.mkdirSync(outDir, { recursive: true });
  const cwd = process.cwd().replace(/\\/g, "/");
  const shippingAddress = [
    order.shipping_street1,
    `${order.shipping_city}, ${order.shipping_state} ${order.shipping_zip}`,
    order.shipping_country === "US" ? "United States" : order.shipping_country,
  ]
    .filter(Boolean)
    .join("\n");

  const itemsToBuild =
    orderItems.length > 0
      ? orderItems
      : [
          {
            id: `${order.id}-item-1`,
            item_index: 1,
            product_id: order.product_id,
            product_type: order.product_type,
            item_title: order.item_title,
            material: order.material,
            is_sample: order.is_sample,
            customer_w_in: order.customer_w_in,
            customer_h_in: order.customer_h_in,
            prod_w_in: order.prod_w_in,
            prod_h_in: order.prod_h_in,
            rolls_count: order.rolls_count,
            quantity: order.quantity,
            personalization_text: order.personalization_text,
          },
        ];

  const isMultiItem = itemsToBuild.length > 1;
  const scriptPath = path.join(process.cwd(), "scripts", "production_engine.py");
  const d = getDb();
  const itemResults: ProductionRunResult[] = [];

  for (const item of itemsToBuild) {
    const product = getProductByIdOrSlug(item.product_id);
    const defaultMaster =
      item.product_type === "WOOD_SIGN" || item.product_type === "STICKER"
        ? `${cwd}/data/masters/wood/wood-cars-marley.png`
        : item.product_type === "SEAMLESS_ROLL"
          ? `${cwd}/data/masters/wallpaper/seamless-branch.tif`
          : `${cwd}/data/masters/wallpaper/mural-italian-baroque.tif`;

    const masterPath = resolveMasterPath(
      options?.customMasterPath || product?.master_path,
      defaultMaster
    );

    const cmW = Math.round(item.prod_w_in * 2.54);
    const cmH = Math.round(item.prod_h_in * 2.54);
    const stampSizeText =
      item.is_sample === 1
        ? 'Sample 20"x15"'
        : item.product_type === "WOOD_SIGN"
          ? `${item.personalization_text || "CUSTOM"} · ${item.prod_w_in}"x${item.prod_h_in}"`
          : `${item.prod_w_in}"x${item.prod_h_in}"`;

    let sizeOptionsText =
      item.is_sample === 1
        ? 'Sample (20"x15" / 50.8x38.1 cm)'
        : item.product_type === "WALL_MURAL" ||
            item.product_type === "SEAMLESS_ROLL"
          ? item.customer_w_in !== item.prod_w_in
            ? `${item.prod_w_in}"x${item.prod_h_in}" (${cmW}x${cmH} cm) [Customer Wall: ${item.customer_w_in}"x${item.customer_h_in}" -> ${item.rolls_count}x23" panels]`
            : `${item.prod_w_in}"x${item.prod_h_in}" (${cmW}x${cmH} cm)`
          : `${item.prod_w_in}"x${item.prod_h_in}" (${cmW}x${cmH} cm)`;

    if (isMultiItem) {
      sizeOptionsText = `${sizeOptionsText} [MULTI-ITEM ORDER: Item ${item.item_index}/${itemsToBuild.length}]`;
    }

    const engineOrderId = isMultiItem
      ? `${order.id}-Item${item.item_index}`
      : order.id;

    const payload = {
      mode: options?.uploadedFilePath ? "UPLOADED_FILE" : "production",
      uploaded_file_path: options?.uploadedFilePath || undefined,
      order_id: engineOrderId,
      order_number: order.order_number,
      product_type: item.product_type,
      design_slug: product?.slug ?? "custom",
      master_path: masterPath,
      repeat_in: product?.repeat_in || 24.0,
      is_sample: item.is_sample === 1,
      width_in: item.customer_w_in,
      height_in: item.customer_h_in,
      crop_x: order.crop_x,
      crop_y: order.crop_y,
      personalization_text: item.personalization_text,
      saturation_boost: order.saturation_boost || 15,
      revision: options?.revision || order.wood_revision || "Rev01",
      render_name_banner: Boolean(options?.renderNameBanner),
      full_res: options?.fullRes ?? false,
      buyer_name: order.buyer_name,
      buyer_email: order.buyer_email,
      shipping_address: shippingAddress,
      ship_by_date: order.ship_by_date,
      order_date: order.order_date,
      shop_name: order.shop_name,
      payment_method: order.payment_method,
      item_title: isMultiItem
        ? `[${item.item_index}/${itemsToBuild.length}] ${item.item_title}`
        : item.item_title,
      quantity: item.quantity,
      material: item.material,
      size_options_text: sizeOptionsText,
      stamp_size_text: stampSizeText,
    };

    const safeOrderId = sanitizeIdentifier(engineOrderId, 56);
    const payloadFile = assertPathWithinDir(
      outDir,
      path.join(outDir, `payload-${safeOrderId}.json`)
    );
    if (!payloadFile) {
      throw new Error("Invalid order payload output path.");
    }
    fs.writeFileSync(payloadFile, JSON.stringify(payload, null, 2), "utf-8");

    const { stdout } = await execFileAsync(
      "python",
      [scriptPath, "--payload", payloadFile, "--out-dir", outDir],
      { encoding: "utf-8", maxBuffer: 20 * 1024 * 1024 }
    );

    const parsed = JSON.parse(stdout.trim()) as ProductionRunResult;
    itemResults.push(parsed);

    if (orderItems.length > 0) {
      d.prepare(
        `UPDATE order_items
         SET print_file = ?, raster_file = ?, preview_file = ?, qc_summary_json = ?, stage = 'FILES_GENERATED'
         WHERE id = ?`
      ).run(
        parsed.print_file,
        parsed.raster_file ?? null,
        parsed.preview_file,
        JSON.stringify(parsed),
        item.id
      );
    }
  }

  const primaryRes = itemResults[0];
  const combinedQc = {
    ...primaryRes,
    multi_item_count: itemResults.length,
    items: itemResults.map((r, i) => ({
      item_index: itemsToBuild[i].item_index,
      print_file: r.print_file,
      raster_file: r.raster_file ?? null,
      preview_file: r.preview_file,
      receipt_file: r.receipt_file,
    })),
  };

  d.prepare(
    `UPDATE orders
     SET print_file = ?,
         raster_file = ?,
         preview_file = ?,
         receipt_file = ?,
         qc_summary_json = ?,
         stage = CASE WHEN stage = 'NEW' THEN 'FILES_GENERATED' ELSE stage END
     WHERE id = ?`
  ).run(
    primaryRes.print_file,
    primaryRes.raster_file ?? null,
    primaryRes.preview_file,
    primaryRes.receipt_file,
    JSON.stringify(combinedQc),
    order.id
  );

  return {
    ...primaryRes,
    order_id: order.id,
  };
}
