import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  computeAggregateSkuStatus,
  getCatalogVariants,
  getChannelMappings,
  getDb,
  getIntegrationSettings,
  getOrderById,
  getOrderDatePair,
  getOrderShipments,
  getProducts,
  insertOrderItem,
  insertOrderShipment,
  type OrderItemRecord,
  type OrderRecord,
  type OrderShipmentRecord,
} from "./db";
import type { CostCurrency, FacilityCode, MaterialCode, ProductType } from "./pricing";
import { assertPathWithinDir, sanitizeIdentifier } from "./security";
import { matchOrderLineItem } from "./skuMatcher";

const execFileAsync = promisify(execFile);

function resolveMaterialForProduct(
  productType: ProductType,
  text: string
): MaterialCode {
  if (productType === "WOOD_SIGN") return "mdf_6mm";
  if (productType === "STICKER") return "vinyl_sticker";
  if (productType === "POSTER") return "archival_poster";
  if (/3m|vinyl/i.test(text)) return "3m_vinyl";
  if (/traditional|textile|nonwoven/i.test(text)) return "traditional_nonwoven";
  return "textured_peel_stick";
}

function computeSyncDimensions(
  productType: ProductType,
  rawW: number,
  rawH: number,
  isSample: boolean
): { prodW: number; prodH: number; rolls: number } {
  const isWallpaper =
    productType === "WALL_MURAL" || productType === "SEAMLESS_ROLL";
  if (isWallpaper && isSample) {
    return { prodW: 20, prodH: 15, rolls: 1 };
  }
  if (isWallpaper) {
    const rolls = Math.max(1, Math.ceil(rawW / 23));
    return { prodW: rolls * 23, prodH: rawH, rolls };
  }
  return { prodW: rawW, prodH: rawH, rolls: 1 };
}

export interface ParcelSpecs {
  lengthIn: number;
  widthIn: number;
  heightIn: number;
  weightLb: number;
  dwtString: string;
}

export function calculateParcelSpecs(order: OrderRecord): ParcelSpecs {
  if (order.is_sample === 1) {
    return {
      lengthIn: 20,
      widthIn: 16,
      heightIn: 1,
      weightLb: 2,
      dwtString: "20,16,1",
    };
  }

  if (order.product_type === "STICKER") {
    return {
      lengthIn: Math.max(12, Math.ceil(order.prod_w_in + 2)),
      widthIn: Math.max(10, Math.ceil(order.prod_h_in + 2)),
      heightIn: 1,
      weightLb: 1,
      dwtString: `${Math.max(12, Math.ceil(order.prod_w_in + 2))},${Math.max(10, Math.ceil(order.prod_h_in + 2))},1`,
    };
  }

  if (order.product_type === "POSTER") {
    const l = Math.min(40, Math.ceil(Math.min(order.prod_w_in, order.prod_h_in) + 4));
    return {
      lengthIn: l,
      widthIn: 4,
      heightIn: 4,
      weightLb: 2,
      dwtString: `${l},4,4`,
    };
  }

  if (order.product_type === "WOOD_SIGN") {
    const l = Math.min(46, Math.ceil(Math.max(order.prod_w_in, order.prod_h_in) + 2));
    const w = Math.min(30, Math.ceil(Math.min(order.prod_w_in, order.prod_h_in) + 2));
    const h = 2;
    const weight = Math.max(2, Math.round((l * w) / 140));
    return {
      lengthIn: l,
      widthIn: w,
      heightIn: h,
      weightLb: weight,
      dwtString: `${l},${w},${h}`,
    };
  }

  // Wallpaper Rolls / Mural (24" physical roll width inside 26"x6"x6" heavy tube)
  const weight = Math.max(2, Math.round(1.5 + order.rolls_count * 1.35));
  return {
    lengthIn: 26,
    widthIn: 6,
    heightIn: 6,
    weightLb: weight,
    dwtString: "26,6,6",
  };
}

export async function createShippingLabelForOrder(
  orderId: string,
  options?: { facility?: FacilityCode; itemIds?: string[] }
): Promise<{
  ok: boolean;
  mode: "GOSHIPPO_LIVE" | "LOCAL_UPS_SANDBOX";
  label_file: string;
  tracking_number: string;
  carrier: string;
  rate_usd?: string;
}> {
  const order = getOrderById(orderId);
  if (!order) {
    throw new Error(`Order not found: ${orderId}`);
  }

  const facility: FacilityCode =
    options?.facility ??
    (order.product_type === "WOOD_SIGN" ? "TURKEY_MDF" : "HOUSTON_US");
  const itemIds =
    options?.itemIds ?? (order.items ? order.items.map((i) => i.id) : []);
  const targetLabelId = options?.facility
    ? `${order.id}-${options.facility}`
    : order.id;

  const settings = getIntegrationSettings();
  const parcel = calculateParcelSpecs(order);
  const outDir = path.join(process.cwd(), "data", "outputs");
  fs.mkdirSync(outDir, { recursive: true });

  // If GoShippo API Token is configured, use live GoShippo REST API
  if (settings.goshippo_api_token && settings.goshippo_api_token.trim().length > 10) {
    const token = settings.goshippo_api_token.trim();
    const shipmentRes = await fetch("https://api.goshippo.com/shipments/", {
      method: "POST",
      headers: {
        Authorization: `ShippoToken ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        address_from: {
          name: settings.sender_name,
          company: settings.sender_company,
          street1: settings.sender_street1,
          city: settings.sender_city,
          state: settings.sender_state,
          zip: settings.sender_zip,
          country: settings.sender_country || "US",
          phone: settings.sender_phone,
        },
        address_to: {
          name: order.shipping_name || order.buyer_name,
          street1: order.shipping_street1,
          city: order.shipping_city,
          state: order.shipping_state,
          zip: order.shipping_zip,
          country: order.shipping_country || "US",
          email: order.buyer_email,
        },
        parcels: [
          {
            length: String(parcel.lengthIn),
            width: String(parcel.widthIn),
            height: String(parcel.heightIn),
            distance_unit: "in",
            weight: String(parcel.weightLb),
            mass_unit: "lb",
          },
        ],
        async: false,
      }),
    });

    if (!shipmentRes.ok) {
      const errText = await shipmentRes.text();
      throw new Error(`GoShippo Shipment Error (${shipmentRes.status}): ${errText}`);
    }

    const shipmentData = (await shipmentRes.json()) as {
      rates?: {
        object_id: string;
        provider: string;
        servicelevel?: { name?: string };
        amount: string;
      }[];
    };

    const rates = shipmentData.rates ?? [];
    if (rates.length === 0) {
      throw new Error("GoShippo returned no shipping rates for this address/parcel.");
    }

    // Prefer UPS Ground if available, otherwise cheapest rate
    const upsRate =
      rates.find((r) => r.provider.toUpperCase().includes("UPS")) ??
      rates.sort((a, b) => parseFloat(a.amount) - parseFloat(b.amount))[0];

    const txRes = await fetch("https://api.goshippo.com/transactions/", {
      method: "POST",
      headers: {
        Authorization: `ShippoToken ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        rate: upsRate.object_id,
        label_file_type: "PDF_4x6",
        async: false,
      }),
    });

    if (!txRes.ok) {
      const errText = await txRes.text();
      throw new Error(`GoShippo Transaction Error (${txRes.status}): ${errText}`);
    }

    const txData = (await txRes.json()) as {
      status: string;
      object_id: string;
      tracking_number: string;
      label_url: string;
      messages?: { text?: string }[];
    };

    if (txData.status !== "SUCCESS") {
      throw new Error(
        `Failed to create GoShippo label: ${JSON.stringify(txData.messages ?? txData)}`
      );
    }

    const pdfResp = await fetch(txData.label_url);
    const pdfBuf = Buffer.from(await pdfResp.arrayBuffer());
    const safeTargetId = sanitizeIdentifier(targetLabelId, 56);
    const labelFilename = `label-${safeTargetId}.pdf`;
    fs.writeFileSync(path.join(outDir, labelFilename), pdfBuf);

    const carrierName = `${upsRate.provider} ${upsRate.servicelevel?.name ?? ""}`.trim();
    const d = getDb();
    d.prepare(
      `UPDATE orders SET label_file = ?, tracking_number = ?, carrier = ?, goshippo_transaction_id = ?, stage = CASE WHEN stage IN ('NEW', 'FILES_GENERATED', 'UPLOADED_KAYRAPRINTS') THEN 'LABEL_CREATED' ELSE stage END WHERE id = ?`
    ).run(
      labelFilename,
      txData.tracking_number,
      carrierName,
      txData.object_id,
      order.id
    );

    insertOrderShipment({
      id: `shp-${order.id}-${facility}`,
      order_id: order.id,
      facility,
      item_ids_json: JSON.stringify(itemIds),
      carrier: carrierName,
      tracking_number: txData.tracking_number,
      label_file: labelFilename,
      goshippo_transaction_id: txData.object_id,
      status: "LABEL_CREATED",
      created_at: Math.floor(Date.now() / 1000),
    });

    return {
      ok: true,
      mode: "GOSHIPPO_LIVE",
      label_file: labelFilename,
      tracking_number: txData.tracking_number,
      carrier: carrierName,
      rate_usd: upsRate.amount,
    };
  }

  // Fallback / Local Sandbox Mode: Generate authentic 4x6 UPS Ground PDF label matching Houston TX 77096 template
  const randSuffix = String(crypto.randomInt(10000000, 99999999));
  const trackingNumber =
    (!options?.facility && order.tracking_number) ||
    `1Z 1G8 8K6 03 ${randSuffix.slice(0, 4)} ${randSuffix.slice(4, 8)}`;

  const safeOrderId = sanitizeIdentifier(targetLabelId, 56);
  const payloadPath = assertPathWithinDir(
    outDir,
    path.join(outDir, `label-payload-${safeOrderId}.json`)
  );
  if (!payloadPath) {
    throw new Error("Invalid label payload output path.");
  }
  const stampSizeText =
    order.is_sample === 1
      ? "Sample 20x15"
      : `${order.prod_w_in}"x${order.prod_h_in}"`;

  fs.writeFileSync(
    payloadPath,
    JSON.stringify({
      order_id: targetLabelId,
      order_number: order.order_number,
      sender_company: settings.sender_company,
      sender_phone: settings.sender_phone,
      sender_street1: settings.sender_street1,
      sender_city: settings.sender_city,
      sender_state: settings.sender_state,
      sender_zip: settings.sender_zip,
      shipping_name: order.shipping_name || order.buyer_name,
      shipping_street1: order.shipping_street1,
      shipping_city: order.shipping_city,
      shipping_state: order.shipping_state,
      shipping_zip: order.shipping_zip,
      weight_lbs: parcel.weightLb,
      dwt_str: parcel.dwtString,
      tracking_number: trackingNumber,
      stamp_size_text: stampSizeText,
    }),
    "utf-8"
  );

  const scriptPath = path.join(process.cwd(), "scripts", "generate_ups_label.py");
  const { stdout } = await execFileAsync(
    "python",
    [scriptPath, "--payload", payloadPath, "--out-dir", outDir],
    { encoding: "utf-8" }
  );
  const parsed = JSON.parse(stdout.trim()) as {
    label_file: string;
    tracking_number: string;
    carrier: string;
  };

  const d = getDb();
  d.prepare(
    `UPDATE orders SET label_file = ?, tracking_number = ?, carrier = ?, stage = CASE WHEN stage IN ('NEW', 'FILES_GENERATED', 'UPLOADED_KAYRAPRINTS') THEN 'LABEL_CREATED' ELSE stage END WHERE id = ?`
  ).run(parsed.label_file, parsed.tracking_number, parsed.carrier, order.id);

  insertOrderShipment({
    id: `shp-${order.id}-${facility}`,
    order_id: order.id,
    facility,
    item_ids_json: JSON.stringify(itemIds),
    carrier: parsed.carrier,
    tracking_number: parsed.tracking_number,
    label_file: parsed.label_file,
    goshippo_transaction_id: null,
    status: "LABEL_CREATED",
    created_at: Math.floor(Date.now() / 1000),
  });

  return {
    ok: true,
    mode: "LOCAL_UPS_SANDBOX",
    label_file: parsed.label_file,
    tracking_number: parsed.tracking_number,
    carrier: parsed.carrier,
  };
}

export async function createSplitShipmentsForOrder(orderId: string): Promise<{
  ok: boolean;
  shipments: OrderShipmentRecord[];
}> {
  const order = getOrderById(orderId);
  if (!order) {
    throw new Error(`Order not found: ${orderId}`);
  }
  const items = order.items ?? [];
  const groups = new Map<FacilityCode, string[]>();
  if (items.length === 0) {
    const defFac: FacilityCode =
      order.product_type === "WOOD_SIGN" ? "TURKEY_MDF" : "HOUSTON_US";
    groups.set(defFac, []);
  } else {
    for (const item of items) {
      const fac = item.facility || "HOUSTON_US";
      const arr = groups.get(fac);
      if (arr) arr.push(item.id);
      else groups.set(fac, [item.id]);
    }
  }

  for (const [fac, itemIds] of groups.entries()) {
    await createShippingLabelForOrder(orderId, { facility: fac, itemIds });
  }

  return {
    ok: true,
    shipments: getOrderShipments(orderId),
  };
}

/**
 * Syncs orders from GoShippo Orders API and/or ShipStation Orders API.
 * Parses custom dimensions (rounding width to 23" multiples for wallpaper) and personalization notes.
 */
export async function syncOrdersFromChannels(): Promise<{
  syncedCount: number;
  source: string;
  details: string[];
}> {
  const settings = getIntegrationSettings();
  const products = getProducts();
  const variants = getCatalogVariants();
  const mappings = getChannelMappings();
  const d = getDb();
  const details: string[] = [];
  let syncedCount = 0;

  // 1. GoShippo Live Order Sync if token exists
  if (settings.goshippo_api_token && settings.goshippo_api_token.trim().length > 10) {
    const res = await fetch("https://api.goshippo.com/orders/", {
      headers: {
        Authorization: `ShippoToken ${settings.goshippo_api_token.trim()}`,
      },
    });
    if (res.ok) {
      const data = (await res.json()) as {
        results?: {
          object_id: string;
          order_number: string;
          shop_app?: string;
          to_address?: {
            name?: string;
            email?: string;
            street1?: string;
            city?: string;
            state?: string;
            zip?: string;
            country?: string;
          };
          line_items?: {
            title?: string;
            sku?: string;
            quantity?: number;
            total_price?: string;
          }[];
          placed_at?: string;
        }[];
      };

      for (const ext of data.results ?? []) {
        const cleanExtNum = sanitizeIdentifier(
          ext.order_number || ext.object_id.slice(0, 8),
          32
        );
        const ordId = `GS-${cleanExtNum}`;
        const exists = d.prepare("SELECT id FROM orders WHERE id = ?").get(ordId);
        if (exists) continue;

        const lineItems =
          ext.line_items && ext.line_items.length > 0
            ? ext.line_items
            : [{ title: "GoShippo Synced Wallpaper Order", quantity: 1 }];

        const { orderDate, shipByDate } = getOrderDatePair(
          ext.placed_at ? new Date(ext.placed_at) : new Date()
        );
        const nowTs = Math.floor(Date.now() / 1000);
        const builtItems: OrderItemRecord[] = [];
        let totalSum = 0;

        lineItems.forEach((li, idx) => {
          const itemTitle = li.title || "GoShippo Synced Order";
          const itemSku = li.sku || "";
          const match = matchOrderLineItem(
            { orderedSku: itemSku, itemTitle },
            { products, variants, mappings }
          );
          const { prodW, prodH, rolls } = computeSyncDimensions(
            match.productType,
            match.widthIn,
            match.heightIn,
            match.isSample
          );
          const qty = Math.max(1, Number(li.quantity ?? 1));
          const liTotal = parseFloat(li.total_price ?? "0") || 0;
          totalSum += liTotal;

          builtItems.push({
            id: `${ordId}-item-${idx + 1}`,
            order_id: ordId,
            item_index: idx + 1,
            ordered_sku: itemSku,
            external_listing_id: "",
            variant_sku: match.variantSku,
            product_id: match.productId,
            sku_match_status: match.status,
            product_type: match.productType,
            item_title: itemTitle,
            variation_text: "",
            material: match.material,
            is_sample: match.isSample ? 1 : 0,
            customer_w_in: match.widthIn,
            customer_h_in: match.heightIn,
            prod_w_in: prodW,
            prod_h_in: prodH,
            rolls_count: rolls,
            quantity: qty,
            personalization_text: "",
            unit_price_usd: Number((liTotal / qty).toFixed(2)),
            unit_cost: match.unitCost,
            cost_currency: match.costCurrency as CostCurrency,
            facility: match.facility,
            print_file: null,
            raster_file: null,
            preview_file: null,
            qc_summary_json: null,
            stage: "NEW",
            created_at: nowTs,
          });
        });

        const primary = builtItems[0];
        const aggStatus = computeAggregateSkuStatus(builtItems);

        d.prepare(
          `INSERT INTO orders (
            id, order_number, source_channel, shop_name, buyer_name, buyer_email,
            shipping_name, shipping_street1, shipping_city, shipping_state, shipping_zip, shipping_country,
            product_id, product_type, item_title, material, is_sample,
            customer_w_in, customer_h_in, prod_w_in, prod_h_in, rolls_count, quantity,
            crop_x, crop_y, personalization_text, saturation_boost, total_usd,
            payment_status, payment_method, stage,
            ordered_sku, external_listing_id, sku_match_status, matched_variant_sku, item_count,
            ship_by_date, order_date, created_at
          ) VALUES (?, ?, 'GOSHIPPO_ETSY', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0.5, 0.5, '', 15, ?, 'PAID', 'Paid via GoShippo Store Sync', 'NEW', ?, '', ?, ?, ?, ?, ?, ?)`
        ).run(
          ordId,
          ext.order_number || ordId,
          settings.shop_name,
          ext.to_address?.name || "Customer",
          ext.to_address?.email || "",
          ext.to_address?.name || "Customer",
          ext.to_address?.street1 || "",
          ext.to_address?.city || "",
          ext.to_address?.state || "",
          ext.to_address?.zip || "",
          ext.to_address?.country || "US",
          primary.product_id,
          primary.product_type,
          builtItems.length > 1
            ? `${primary.item_title} (+${builtItems.length - 1} more)`
            : primary.item_title,
          primary.material,
          primary.is_sample,
          primary.customer_w_in,
          primary.customer_h_in,
          primary.prod_w_in,
          primary.prod_h_in,
          primary.rolls_count,
          builtItems.reduce((s, it) => s + it.quantity, 0),
          Number(totalSum.toFixed(2)),
          primary.ordered_sku,
          aggStatus,
          primary.variant_sku,
          builtItems.length,
          shipByDate,
          orderDate,
          nowTs
        );

        for (const item of builtItems) {
          insertOrderItem(item);
        }
        syncedCount++;
        details.push(
          `GoShippo #${ext.order_number}: ${builtItems.length} item(s) [${aggStatus}]`
        );
      }
      return { syncedCount, source: "GoShippo Live API", details };
    }
  }

  // 2. ShipStation Live Order Sync if key & secret exist
  if (
    settings.shipstation_api_key &&
    settings.shipstation_api_secret &&
    settings.shipstation_api_key.trim().length > 5
  ) {
    const auth = Buffer.from(
      `${settings.shipstation_api_key.trim()}:${settings.shipstation_api_secret.trim()}`
    ).toString("base64");
    const res = await fetch(
      "https://ssapi.shipstation.com/orders?orderStatus=awaiting_shipment&pageSize=25",
      {
        headers: { Authorization: `Basic ${auth}` },
      }
    );
    if (res.ok) {
      const data = (await res.json()) as {
        orders?: {
          orderId: number;
          orderNumber: string;
          orderDate?: string;
          customerEmail?: string;
          shipTo?: {
            name?: string;
            street1?: string;
            city?: string;
            state?: string;
            postalCode?: string;
            country?: string;
          };
          items?: {
            name?: string;
            sku?: string;
            quantity?: number;
            unitPrice?: number;
            options?: { name?: string; value?: string }[];
          }[];
        }[];
      };

      for (const ext of data.orders ?? []) {
        const cleanSsNum = sanitizeIdentifier(
          ext.orderNumber || String(ext.orderId),
          32
        );
        const ordId = `SS-${cleanSsNum}`;
        const exists = d.prepare("SELECT id FROM orders WHERE id = ?").get(ordId);
        if (exists) continue;

        const rawItems =
          ext.items && ext.items.length > 0
            ? ext.items
            : [{ name: "ShipStation Synced Order", quantity: 1 }];
        const { orderDate, shipByDate } = getOrderDatePair(
          ext.orderDate ? new Date(ext.orderDate) : new Date()
        );
        const nowTs = Math.floor(Date.now() / 1000);
        const builtItems: OrderItemRecord[] = [];
        let totalSum = 0;

        rawItems.forEach((it, idx) => {
          const itemTitle = it.name || "ShipStation Synced Order";
          const itemSku = it.sku || "";
          const optionsStr = (it.options ?? [])
            .map((o) => `${o.name}: ${o.value}`)
            .join(" | ");
          const persOpt = it.options?.find((o) =>
            /personal|name|text/i.test(o.name ?? "")
          );
          const match = matchOrderLineItem(
            { orderedSku: itemSku, itemTitle, variationText: optionsStr },
            { products, variants, mappings }
          );
          const { prodW, prodH, rolls } = computeSyncDimensions(
            match.productType,
            match.widthIn,
            match.heightIn,
            match.isSample
          );
          const qty = Math.max(1, Number(it.quantity ?? 1));
          const unitPrice = Number(it.unitPrice ?? 180) || 180;
          totalSum += unitPrice * qty;

          builtItems.push({
            id: `${ordId}-item-${idx + 1}`,
            order_id: ordId,
            item_index: idx + 1,
            ordered_sku: itemSku,
            external_listing_id: "",
            variant_sku: match.variantSku,
            product_id: match.productId,
            sku_match_status: match.status,
            product_type: match.productType,
            item_title: itemTitle,
            variation_text: optionsStr,
            material: match.material,
            is_sample: match.isSample ? 1 : 0,
            customer_w_in: match.widthIn,
            customer_h_in: match.heightIn,
            prod_w_in: prodW,
            prod_h_in: prodH,
            rolls_count: rolls,
            quantity: qty,
            personalization_text: persOpt?.value ?? "",
            unit_price_usd: unitPrice,
            unit_cost: match.unitCost,
            cost_currency: match.costCurrency as CostCurrency,
            facility: match.facility,
            print_file: null,
            raster_file: null,
            preview_file: null,
            qc_summary_json: null,
            stage: "NEW",
            created_at: nowTs,
          });
        });

        const primary = builtItems[0];
        const aggStatus = computeAggregateSkuStatus(builtItems);

        d.prepare(
          `INSERT INTO orders (
            id, order_number, source_channel, shop_name, buyer_name, buyer_email,
            shipping_name, shipping_street1, shipping_city, shipping_state, shipping_zip, shipping_country,
            product_id, product_type, item_title, material, is_sample,
            customer_w_in, customer_h_in, prod_w_in, prod_h_in, rolls_count, quantity,
            crop_x, crop_y, personalization_text, saturation_boost, total_usd,
            payment_status, payment_method, stage,
            ordered_sku, external_listing_id, sku_match_status, matched_variant_sku, item_count,
            ship_by_date, order_date, created_at
          ) VALUES (?, ?, 'SHIPSTATION', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0.5, 0.5, ?, 15, ?, 'PAID', 'Paid via ShipStation Sync', 'NEW', ?, '', ?, ?, ?, ?, ?, ?)`
        ).run(
          ordId,
          ext.orderNumber || String(ext.orderId),
          settings.shop_name,
          ext.shipTo?.name || "Customer",
          ext.customerEmail || "",
          ext.shipTo?.name || "Customer",
          ext.shipTo?.street1 || "",
          ext.shipTo?.city || "",
          ext.shipTo?.state || "",
          ext.shipTo?.postalCode || "",
          ext.shipTo?.country || "US",
          primary.product_id,
          primary.product_type,
          builtItems.length > 1
            ? `${primary.item_title} (+${builtItems.length - 1} more)`
            : primary.item_title,
          primary.material,
          primary.is_sample,
          primary.customer_w_in,
          primary.customer_h_in,
          primary.prod_w_in,
          primary.prod_h_in,
          primary.rolls_count,
          builtItems.reduce((s, it) => s + it.quantity, 0),
          primary.personalization_text,
          Number(totalSum.toFixed(2)),
          primary.ordered_sku,
          aggStatus,
          primary.variant_sku,
          builtItems.length,
          shipByDate,
          orderDate,
          nowTs
        );

        for (const item of builtItems) {
          insertOrderItem(item);
        }
        syncedCount++;
        details.push(
          `ShipStation #${ext.orderNumber}: ${builtItems.length} item(s) [${aggStatus}]`
        );
      }
      return { syncedCount, source: "ShipStation Live API", details };
    }
  }

  return {
    syncedCount: 0,
    source: "Demo / Local Mode (Live orders sync once a GoShippo or ShipStation API key is entered in Settings)",
    details,
  };
}

export async function pushTrackingForOrder(orderId: string): Promise<{
  ok: boolean;
  mode: "PUSHED_SHIPSTATION" | "LOGGED_EMAIL_READY";
  trackingNumber: string;
  trackingUrl: string;
  emailDraft: {
    to: string;
    subject: string;
    body: string;
  };
}> {
  const order = getOrderById(orderId);
  if (!order) {
    throw new Error(`Order not found: ${orderId}`);
  }
  const activeShipments = (order.shipments ?? []).filter((s) =>
    Boolean(s.tracking_number?.trim())
  );
  const primaryTracking =
    activeShipments[0]?.tracking_number || order.tracking_number || "";
  if (!primaryTracking.trim()) {
    throw new Error("Create a UPS shipping label before pushing tracking.");
  }

  const settings = getIntegrationSettings();
  const cleanTracking = primaryTracking.replace(/\s+/g, "");
  const trackingUrl = `https://www.ups.com/track?tracknum=${encodeURIComponent(cleanTracking)}`;

  const trackingLines =
    activeShipments.length > 1
      ? activeShipments.map((s, idx) => {
          const tn = (s.tracking_number || "").trim();
          const url = `https://www.ups.com/track?tracknum=${encodeURIComponent(
            tn.replace(/\s+/g, "")
          )}`;
          return `Package ${idx + 1} (${s.facility} · ${s.carrier || "UPS"}): ${tn}\nTrack: ${url}`;
        })
      : [
          `Tracking Number: ${primaryTracking}`,
          `Track Your Package: ${trackingUrl}`,
        ];

  const emailDraft = {
    to: order.buyer_email || "",
    subject: `Your ${order.shop_name || "PodFinch"} Order #${order.order_number} Has Shipped!`,
    body: [
      `Hi ${order.buyer_name || "there"},`,
      "",
      `Good news! Your custom order (#${order.order_number}) — ${order.item_title} — has shipped via ${order.carrier || "UPS Ground"}.`,
      "",
      ...trackingLines,
      "",
      `Thank you for supporting ${order.shop_name || "our studio"}!`,
    ].join("\n"),
  };

  let mode: "PUSHED_SHIPSTATION" | "LOGGED_EMAIL_READY" = "LOGGED_EMAIL_READY";

  if (
    order.source_channel === "SHIPSTATION" &&
    settings.shipstation_api_key?.trim() &&
    settings.shipstation_api_secret?.trim()
  ) {
    const auth = Buffer.from(
      `${settings.shipstation_api_key.trim()}:${settings.shipstation_api_secret.trim()}`
    ).toString("base64");
    const numericId = Number(order.order_number.replace(/\D/g, ""));
    if (Number.isFinite(numericId) && numericId > 0) {
      const ssRes = await fetch(
        "https://ssapi.shipstation.com/orders/markasshipped",
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            orderId: numericId,
            carrierCode: "ups",
            trackingNumber: cleanTracking,
            notifyCustomer: true,
            notifySalesChannel: true,
          }),
        }
      );
      if (!ssRes.ok) {
        const errText = await ssRes.text();
        throw new Error(
          `ShipStation MarkAsShipped Error (${ssRes.status}): ${errText.slice(0, 180)}`
        );
      }
      mode = "PUSHED_SHIPSTATION";
    }
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const d = getDb();
  d.prepare(
    `UPDATE orders
     SET tracking_pushed_at = ?,
         tracking_push_status = ?,
         stage = 'SHIPPED'
     WHERE id = ?`
  ).run(nowSec, mode, order.id);
  d.prepare(
    `UPDATE order_shipments SET status = 'SHIPPED' WHERE order_id = ?`
  ).run(order.id);

  return {
    ok: true,
    mode,
    trackingNumber: primaryTracking,
    trackingUrl,
    emailDraft,
  };
}
