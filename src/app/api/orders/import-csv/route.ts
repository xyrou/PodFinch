import { NextResponse } from "next/server";
import {
  computeAggregateSkuStatus,
  getCatalogVariants,
  getChannelMappings,
  getDb,
  getIntegrationSettings,
  getOrderDatePair,
  getOrders,
  getPricingConfig,
  getProducts,
  insertOrderItem,
  type OrderItemRecord,
} from "@/lib/db";
import {
  calculateStickerOrPosterOrder,
  calculateWallpaperOrder,
  calculateWoodSignOrder,
  type CostCurrency,
  type MaterialCode,
  type ProductType,
} from "@/lib/pricing";
import {
  enforceApiSecurity,
  safeErrorMessage,
  sanitizeIdentifier,
  validateUploadedFile,
} from "@/lib/security";
import { matchOrderLineItem } from "@/lib/skuMatcher";

/**
 * RFC-4180 compliant stateful CSV parser handling quoted fields, embedded commas/newlines, and escaped "".
 */
function parseCsvRows(raw: string): string[][] {
  const text = raw.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") i++;
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell !== "")) {
    rows.push(row);
  }
  return rows;
}

function normKey(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function pickField(
  record: Record<string, string>,
  aliases: string[],
  fallback = ""
): string {
  for (const a of aliases) {
    const val = record[a];
    if (val !== undefined && val !== "") return val;
  }
  return fallback;
}

function resolveProductType(raw: string, fallback: ProductType): ProductType {
  const up = raw.toUpperCase().replace(/[^A-Z_]/g, "");
  if (
    up === "WALL_MURAL" ||
    up === "SEAMLESS_ROLL" ||
    up === "WOOD_SIGN" ||
    up === "STICKER" ||
    up === "POSTER"
  ) {
    return up;
  }
  if (/WOOD|MDF|SIGN/.test(up)) return "WOOD_SIGN";
  if (/STICKER|DECAL/.test(up)) return "STICKER";
  if (/POSTER/.test(up)) return "POSTER";
  if (/SEAMLESS|ROLL/.test(up)) return "SEAMLESS_ROLL";
  if (/MURAL/.test(up)) return "WALL_MURAL";
  return fallback;
}

function resolveMaterial(pt: ProductType, raw: string): MaterialCode {
  if (pt === "WOOD_SIGN") return "mdf_6mm";
  if (pt === "STICKER") return "vinyl_sticker";
  if (pt === "POSTER") return "archival_poster";
  const low = raw.toLowerCase();
  if (/3m|vinyl|smooth/.test(low)) return "3m_vinyl";
  if (/traditional|textile|nonwoven|paste/.test(low)) {
    return "traditional_nonwoven";
  }
  return "textured_peel_stick";
}

export async function POST(req: Request) {
  const denied = enforceApiSecurity(req);
  if (denied) return denied;
  try {
    let csvText = "";
    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const fd = await req.formData();
      const file = fd.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json(
          { ok: false, error: "No CSV file was uploaded." },
          { status: 400 }
        );
      }
      const checked = await validateUploadedFile(file, "csv");
      if (!checked.ok) {
        return NextResponse.json(
          { ok: false, error: checked.error },
          { status: 400 }
        );
      }
      csvText = checked.buffer.toString("utf8");
    } else {
      const body = (await req.json()) as { csvText?: string };
      csvText = body.csvText ?? "";
      if (csvText.length > 10 * 1024 * 1024) {
        return NextResponse.json(
          { ok: false, error: "CSV payload exceeds 10 MB limit." },
          { status: 400 }
        );
      }
    }

    const rows = parseCsvRows(csvText);
    if (rows.length < 2) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "CSV must contain a header row and at least one order data row.",
        },
        { status: 400 }
      );
    }
    if (rows.length - 1 > 500) {
      return NextResponse.json(
        {
          ok: false,
          error: "Maximum 500 order rows allowed per CSV import.",
        },
        { status: 400 }
      );
    }

    const headers = rows[0].map(normKey);
    const products = getProducts();
    const variants = getCatalogVariants();
    const mappings = getChannelMappings();
    const pricingConfig = getPricingConfig();
    const integrations = getIntegrationSettings();
    const d = getDb();
    const { orderDate, shipByDate } = getOrderDatePair(new Date());

    let importedCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];

    const checkDupStmt = d.prepare(
      "SELECT id FROM orders WHERE order_number = ? OR id = ?"
    );
    const insertStmt = d.prepare(
      `INSERT INTO orders (
        id, order_number, source_channel, shop_name, buyer_name, buyer_email,
        shipping_name, shipping_street1, shipping_city, shipping_state, shipping_zip, shipping_country,
        product_id, product_type, item_title, material, is_sample,
        customer_w_in, customer_h_in, prod_w_in, prod_h_in, rolls_count, quantity,
        crop_x, crop_y, personalization_text, saturation_boost, total_usd,
        payment_status, payment_method, stage, operator_notes,
        ordered_sku, external_listing_id, sku_match_status, matched_variant_sku, item_count,
        ship_by_date, order_date, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0.5, 0.5, ?, 15, ?, 'PAID', 'Imported via CSV', 'NEW', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const baseTs = Math.floor(Date.now() / 1000);

    interface CsvOrderGroup {
      orderId: string;
      cleanNum: string;
      channel: "STOREFRONT_STRIPE" | "GOSHIPPO_ETSY" | "SHIPSTATION" | "MANUAL";
      buyerName: string;
      buyerEmail: string;
      shippingName: string;
      street1: string;
      city: string;
      state: string;
      zip: string;
      country: string;
      notes: string;
      items: OrderItemRecord[];
      createdTs: number;
    }

    const grouped = new Map<string, CsvOrderGroup>();

    for (let rIdx = 1; rIdx < rows.length; rIdx++) {
      const cells = rows[rIdx];
      const rec: Record<string, string> = {};
      for (let c = 0; c < headers.length; c++) {
        if (headers[c]) rec[headers[c]] = cells[c] ?? "";
      }

      try {
        const rawOrderNum =
          pickField(rec, ["ordernumber", "orderid", "name", "order"]) ||
          String(4250000000 + rIdx + Math.floor(Math.random() * 10000));
        const cleanNum = sanitizeIdentifier(rawOrderNum.replace(/^#/, ""), 36);
        const orderId = cleanNum.startsWith("ORD-")
          ? cleanNum
          : `ORD-${cleanNum}`;

        if (!grouped.has(orderId)) {
          const exists = checkDupStmt.get(cleanNum, orderId);
          if (exists) {
            skippedCount++;
            continue;
          }
        }

        const orderedSku = pickField(
          rec,
          ["sku", "lineitemsku", "variantsku", "orderedsku", "itemsku"],
          ""
        );
        const externalListingId = pickField(
          rec,
          ["listingid", "etsylistingid", "externallistingid"],
          ""
        );
        const variationText = pickField(
          rec,
          ["variations", "variation", "options", "variant", "size"],
          ""
        );
        const itemTitle = pickField(
          rec,
          ["itemtitle", "title", "product", "productname", "lineitemname"],
          "Imported POD Item"
        );

        const match = matchOrderLineItem(
          { orderedSku, externalListingId, itemTitle, variationText },
          { products, variants, mappings }
        );
        const matchedProd = products.find((p) => p.id === match.productId);

        const rawType = pickField(rec, ["producttype", "type"], "");
        const productType = rawType
          ? resolveProductType(rawType, match.productType)
          : match.productType;

        const rawMat = pickField(rec, ["material", "substrate"], "");
        const materialCode = rawMat
          ? resolveMaterial(productType, rawMat)
          : match.material;

        const isSampleRaw = pickField(rec, ["issample", "sample"], "");
        const isSample =
          /^(1|true|yes|sample)$/i.test(isSampleRaw) ||
          match.isSample ||
          /sample/i.test(`${itemTitle} ${variationText}`)
            ? 1
            : 0;

        const rawW =
          parseFloat(
            pickField(rec, ["width", "widthin", "prodwidthin", "w"], "")
          ) || match.widthIn;
        const rawH =
          parseFloat(
            pickField(rec, ["height", "heightin", "prodheightin", "h"], "")
          ) || match.heightIn;

        let prodW = rawW;
        let prodH = rawH;
        let rolls = 1;
        let computedUnitPrice = 65;

        if (productType === "WOOD_SIGN") {
          const wood = calculateWoodSignOrder({
            widthIn: rawW,
            aspectRatio: matchedProd?.aspect_ratio || 1.59,
            config: pricingConfig,
          });
          prodW = wood.widthIn;
          prodH = wood.heightIn;
          computedUnitPrice = wood.salePriceUsd;
        } else if (productType === "STICKER" || productType === "POSTER") {
          const sp = calculateStickerOrPosterOrder({
            productType,
            widthIn: rawW,
            heightIn: rawH,
            config: pricingConfig,
          });
          prodW = sp.widthIn;
          prodH = sp.heightIn;
          computedUnitPrice = sp.salePriceUsd;
        } else {
          const wall = calculateWallpaperOrder({
            productType,
            enteredWidthIn: rawW,
            enteredHeightIn: rawH,
            material: materialCode,
            isSample: isSample === 1,
            config: pricingConfig,
          });
          prodW = wall.productionWidthIn;
          prodH = wall.productionHeightIn;
          rolls = wall.rollsRequired;
          computedUnitPrice = wall.salePriceUsd;
        }

        const qty = Math.max(
          1,
          parseInt(pickField(rec, ["quantity", "qty"], "1"), 10) || 1
        );
        const totalRaw = parseFloat(
          pickField(rec, ["totalusd", "total", "price", "amount"], "")
        );
        const lineTotalUsd =
          !Number.isNaN(totalRaw) && totalRaw > 0
            ? Number(totalRaw.toFixed(2))
            : Number((computedUnitPrice * qty).toFixed(2));

        const buyerName = pickField(
          rec,
          ["buyername", "customer", "fullname", "shippingname"],
          "CSV Customer"
        );
        const buyerEmail = pickField(rec, ["buyeremail", "email"], "");
        const shippingName = pickField(
          rec,
          ["shippingname", "recipient", "buyername", "customer"],
          buyerName
        );
        const street1 = pickField(
          rec,
          ["street1", "address1", "shippingstreet", "shippingstreet1", "address"],
          ""
        );
        const city = pickField(rec, ["city", "shippingcity"], "");
        const state = pickField(rec, ["state", "shippingstate", "province"], "");
        const zip = pickField(
          rec,
          ["zip", "postalcode", "shippingzip", "zipcode"],
          ""
        );
        const country = pickField(rec, ["country", "shippingcountry"], "US");
        const personalization = pickField(
          rec,
          ["personalization", "personalizationtext", "customtext"],
          ""
        );
        const notes = pickField(rec, ["note", "notes", "operatornotes"], "");
        const channelRaw = pickField(
          rec,
          ["channel", "sourcechannel"],
          "MANUAL"
        ).toUpperCase();
        const channel =
          channelRaw === "GOSHIPPO_ETSY" ||
          channelRaw === "SHIPSTATION" ||
          channelRaw === "STOREFRONT_STRIPE"
            ? channelRaw
            : "MANUAL";

        let group = grouped.get(orderId);
        if (!group) {
          group = {
            orderId,
            cleanNum,
            channel,
            buyerName,
            buyerEmail,
            shippingName,
            street1,
            city,
            state,
            zip,
            country,
            notes,
            items: [],
            createdTs: baseTs + rIdx,
          };
          grouped.set(orderId, group);
        }

        const itemIdx = group.items.length + 1;
        group.items.push({
          id: `${orderId}-item-${itemIdx}`,
          order_id: orderId,
          item_index: itemIdx,
          ordered_sku: orderedSku,
          external_listing_id: externalListingId,
          variant_sku: match.variantSku,
          product_id: match.productId,
          sku_match_status: match.status,
          product_type: productType,
          item_title: itemTitle,
          variation_text: variationText,
          material: materialCode,
          is_sample: isSample,
          customer_w_in: rawW,
          customer_h_in: rawH,
          prod_w_in: prodW,
          prod_h_in: prodH,
          rolls_count: rolls,
          quantity: qty,
          personalization_text: personalization,
          unit_price_usd: Number((lineTotalUsd / qty).toFixed(2)),
          unit_cost: match.unitCost,
          cost_currency: match.costCurrency as CostCurrency,
          facility: match.facility,
          print_file: null,
          raster_file: null,
          preview_file: null,
          qc_summary_json: null,
          stage: "NEW",
          created_at: group.createdTs,
        });
      } catch (rowErr) {
        errors.push(`Row ${rIdx + 1}: ${(rowErr as Error).message}`);
      }
    }

    for (const grp of grouped.values()) {
      const primary = grp.items[0];
      const aggStatus = computeAggregateSkuStatus(grp.items);
      const totalUsd = Number(
        grp.items
          .reduce((acc, it) => acc + it.unit_price_usd * it.quantity, 0)
          .toFixed(2)
      );
      const totalQty = grp.items.reduce((acc, it) => acc + it.quantity, 0);

      insertStmt.run(
        grp.orderId,
        grp.cleanNum,
        grp.channel,
        integrations.shop_name || "AlpWallStudio",
        grp.buyerName,
        grp.buyerEmail,
        grp.shippingName,
        grp.street1,
        grp.city,
        grp.state,
        grp.zip,
        grp.country,
        primary.product_id,
        primary.product_type,
        grp.items.length > 1
          ? `${primary.item_title} (+${grp.items.length - 1} more)`
          : primary.item_title,
        primary.material,
        primary.is_sample,
        primary.customer_w_in,
        primary.customer_h_in,
        primary.prod_w_in,
        primary.prod_h_in,
        primary.rolls_count,
        totalQty,
        primary.personalization_text,
        totalUsd,
        grp.notes,
        primary.ordered_sku,
        primary.external_listing_id,
        aggStatus,
        primary.variant_sku,
        grp.items.length,
        shipByDate,
        orderDate,
        grp.createdTs
      );

      for (const item of grp.items) {
        insertOrderItem(item);
      }
      importedCount++;
    }

    return NextResponse.json({
      ok: true,
      importedCount,
      skippedCount,
      errors,
      orders: getOrders(),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "CSV import failed.") },
      { status: 500 }
    );
  }
}
