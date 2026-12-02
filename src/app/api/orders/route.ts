import { NextResponse } from "next/server";
import {
  ALLOWED_ORDER_STAGES,
  getCatalogVariantBySku,
  getDb,
  getOrderById,
  getOrderDatePair,
  getOrderItems,
  getOrders,
  getProductByIdOrSlug,
  insertOrderItem,
  recomputeOrderMatchSummary,
  upsertChannelMapping,
  type OrderStage,
} from "@/lib/db";
import {
  createShippingLabelForOrder,
  createSplitShipmentsForOrder,
  pushTrackingForOrder,
  syncOrdersFromChannels,
} from "@/lib/goshippo";
import { generateProductionPackageForOrder } from "@/lib/production";
import {
  enforceApiSecurity,
  safeErrorMessage,
  sanitizeIdentifier,
} from "@/lib/security";
import { normalizeListingTitle, normalizeSku } from "@/lib/skuMatcher";

function isValidStage(stage: unknown): stage is OrderStage {
  return (
    typeof stage === "string" &&
    (ALLOWED_ORDER_STAGES as readonly string[]).includes(stage)
  );
}

export async function GET(req: Request) {
  const denied = enforceApiSecurity(req, {
    requireSameOrigin: false,
    requireAdmin: true,
  });
  if (denied) return denied;
  const orders = getOrders();
  const totalRevenueUsd = orders.reduce((acc, o) => acc + o.total_usd, 0);
  const readyForKayraPrints = orders.filter(
    (o) => o.print_file && o.receipt_file
  ).length;
  const labelsCreated = orders.filter((o) => Boolean(o.label_file)).length;
  const unmatchedCount = orders.filter(
    (o) =>
      o.sku_match_status === "UNMATCHED" || o.sku_match_status === "SUGGESTED"
  ).length;
  const actionRequiredCount = orders.filter(
    (o) =>
      o.stage !== "SHIPPED" &&
      (!o.print_file ||
        !o.receipt_file ||
        !o.label_file ||
        o.payment_status === "PENDING" ||
        o.sku_match_status === "UNMATCHED" ||
        o.sku_match_status === "SUGGESTED")
  ).length;

  return NextResponse.json({
    orders,
    kpis: {
      totalOrders: orders.length,
      actionRequiredCount,
      unmatchedCount,
      readyForKayraPrints,
      labelsCreated,
      totalRevenueUsd: Number(totalRevenueUsd.toFixed(2)),
    },
  });
}

export async function POST(req: Request) {
  const denied = enforceApiSecurity(req);
  if (denied) return denied;
  try {
    const body = (await req.json()) as {
      action:
        | "generate_files"
        | "create_label"
        | "create_split_labels"
        | "link_order_item"
        | "update_stage"
        | "bulk_update_stage"
        | "bulk_fulfill"
        | "reprint_order"
        | "push_tracking"
        | "update_details"
        | "sync_channels";
      orderId?: string;
      orderIds?: string[];
      itemId?: string;
      productId?: string;
      variantSku?: string;
      rememberMapping?: boolean;
      rememberBy?: "SKU" | "LISTING_ID" | "TITLE_VARIATION";
      stage?: string;
      fullRes?: boolean;
      renderNameBanner?: boolean;
      generateFiles?: boolean;
      createLabels?: boolean;
      reason?: string;
      buyer_name?: string;
      buyer_email?: string;
      shipping_name?: string;
      shipping_street1?: string;
      shipping_city?: string;
      shipping_state?: string;
      shipping_zip?: string;
      shipping_country?: string;
      personalization_text?: string;
      operator_notes?: string;
      wood_revision?: string;
      wood_proof_status?: string;
      ship_by_date?: string;
    };

    if (body.action === "sync_channels") {
      const syncResult = await syncOrdersFromChannels();
      return NextResponse.json({
        ok: true,
        ...syncResult,
        orders: getOrders(),
      });
    }

    if (body.action === "bulk_update_stage") {
      if (!isValidStage(body.stage)) {
        return NextResponse.json(
          { ok: false, error: `Invalid stage: ${String(body.stage)}` },
          { status: 400 }
        );
      }
      const ids = Array.isArray(body.orderIds)
        ? body.orderIds.filter((id) => typeof id === "string" && id.trim())
        : [];
      if (ids.length === 0) {
        return NextResponse.json(
          { ok: false, error: "orderIds array is required." },
          { status: 400 }
        );
      }
      if (ids.length > 100) {
        return NextResponse.json(
          { ok: false, error: "Maximum 100 orders per bulk stage update." },
          { status: 400 }
        );
      }
      const d = getDb();
      const stmt = d.prepare("UPDATE orders SET stage = ? WHERE id = ?");
      for (const id of ids) {
        stmt.run(body.stage, id);
      }
      return NextResponse.json({
        ok: true,
        updatedCount: ids.length,
        orders: getOrders(),
      });
    }

    if (body.action === "bulk_fulfill") {
      const ids = Array.isArray(body.orderIds)
        ? body.orderIds.filter((id) => typeof id === "string" && id.trim())
        : [];
      if (ids.length === 0) {
        return NextResponse.json(
          { ok: false, error: "orderIds array is required." },
          { status: 400 }
        );
      }
      if (ids.length > 25) {
        return NextResponse.json(
          { ok: false, error: "Maximum 25 orders per bulk fulfill request." },
          { status: 400 }
        );
      }

      const wantFiles = body.generateFiles !== false;
      const wantLabels = body.createLabels !== false;
      const results: { orderId: string; ok: boolean; error?: string }[] = [];

      for (const id of ids) {
        try {
          const ord = getOrderById(id);
          if (!ord) {
            results.push({ orderId: id, ok: false, error: "Order not found" });
            continue;
          }
          if (wantFiles && (!ord.print_file || !ord.receipt_file)) {
            await generateProductionPackageForOrder(id, { fullRes: false });
          }
          const refreshed = getOrderById(id);
          if (wantLabels && refreshed && !refreshed.label_file) {
            await createShippingLabelForOrder(id);
          }
          results.push({ orderId: id, ok: true });
        } catch (err) {
          results.push({
            orderId: id,
            ok: false,
            error: (err as Error).message,
          });
        }
      }

      const succeededCount = results.filter((r) => r.ok).length;
      const failedCount = results.length - succeededCount;

      return NextResponse.json({
        ok: true,
        succeededCount,
        failedCount,
        results,
        orders: getOrders(),
      });
    }

    if (!body.orderId) {
      return NextResponse.json(
        { ok: false, error: "orderId is required." },
        { status: 400 }
      );
    }

    if (body.action === "generate_files") {
      try {
        const prod = await generateProductionPackageForOrder(body.orderId, {
          fullRes: Boolean(body.fullRes),
          renderNameBanner: Boolean(body.renderNameBanner),
        });
        return NextResponse.json({
          ok: true,
          production: prod,
          orders: getOrders(),
        });
      } catch (genErr) {
        const msg = genErr instanceof Error ? genErr.message : "";
        if (msg.includes("SKU_MATCH_LOCKED:")) {
          return NextResponse.json(
            { ok: false, error: safeErrorMessage(genErr) },
            { status: 409 }
          );
        }
        throw genErr;
      }
    }

    if (body.action === "link_order_item") {
      const ord = getOrderById(body.orderId);
      if (!ord) {
        return NextResponse.json(
          { ok: false, error: `Order not found: ${body.orderId}` },
          { status: 404 }
        );
      }
      if (!body.productId) {
        return NextResponse.json(
          { ok: false, error: "productId is required to link order item." },
          { status: 400 }
        );
      }
      const prod = getProductByIdOrSlug(body.productId);
      if (!prod) {
        return NextResponse.json(
          { ok: false, error: `Product not found: ${body.productId}` },
          { status: 404 }
        );
      }
      const variant = body.variantSku
        ? getCatalogVariantBySku(body.variantSku)
        : undefined;
      const items = getOrderItems(ord.id);
      const targetItem =
        (body.itemId ? items.find((i) => i.id === body.itemId) : items[0]) ??
        items[0];
      if (!targetItem) {
        return NextResponse.json(
          { ok: false, error: "Order item not found." },
          { status: 404 }
        );
      }

      const d = getDb();
      d.prepare(
        `UPDATE order_items
         SET product_id = ?,
             variant_sku = ?,
             sku_match_status = 'MANUAL',
             product_type = ?,
             material = ?,
             prod_w_in = ?,
             prod_h_in = ?,
             unit_cost = ?,
             cost_currency = ?,
             facility = ?
         WHERE id = ?`
      ).run(
        prod.id,
        variant?.sku ?? targetItem.variant_sku ?? null,
        variant?.product_type ?? prod.product_type,
        variant?.material ?? targetItem.material,
        variant?.width_in ?? targetItem.prod_w_in,
        variant?.height_in ?? targetItem.prod_h_in,
        variant?.unit_cost ?? targetItem.unit_cost,
        variant?.cost_currency ?? targetItem.cost_currency,
        variant?.facility ?? targetItem.facility,
        targetItem.id
      );

      recomputeOrderMatchSummary(ord.id);

      let savedMapping = null;
      if (body.rememberMapping) {
        const pref = body.rememberBy;
        if (pref === "LISTING_ID" || (!pref && targetItem.external_listing_id)) {
          if (targetItem.external_listing_id.trim()) {
            savedMapping = upsertChannelMapping({
              channel: ord.source_channel,
              match_type: "LISTING_ID",
              match_key: targetItem.external_listing_id.trim(),
              product_id: prod.id,
              variant_sku: variant?.sku ?? targetItem.variant_sku,
              notes: `Linked from Order #${ord.order_number}`,
            });
          }
        } else if (pref === "SKU" || (!pref && targetItem.ordered_sku)) {
          const cleanSku = normalizeSku(targetItem.ordered_sku);
          if (cleanSku) {
            savedMapping = upsertChannelMapping({
              channel: ord.source_channel,
              match_type: "SKU",
              match_key: cleanSku,
              product_id: prod.id,
              variant_sku: variant?.sku ?? targetItem.variant_sku,
              notes: `Linked from Order #${ord.order_number}`,
            });
          }
        }

        if (!savedMapping) {
          const titleKey = normalizeListingTitle(
            `${targetItem.item_title} ${targetItem.variation_text}`
          );
          if (titleKey) {
            savedMapping = upsertChannelMapping({
              channel: ord.source_channel,
              match_type: "TITLE_VARIATION",
              match_key: titleKey,
              product_id: prod.id,
              variant_sku: variant?.sku ?? targetItem.variant_sku,
              notes: `Linked from Order #${ord.order_number}`,
            });
          }
        }
      }

      return NextResponse.json({
        ok: true,
        order: getOrderById(ord.id),
        savedMapping,
        orders: getOrders(),
      });
    }

    if (body.action === "create_split_labels") {
      const res = await createSplitShipmentsForOrder(body.orderId);
      return NextResponse.json({
        ok: true,
        shipments: res.shipments,
        orders: getOrders(),
      });
    }

    if (body.action === "push_tracking") {
      const pushRes = await pushTrackingForOrder(body.orderId);
      return NextResponse.json({
        ok: true,
        push: pushRes,
        orders: getOrders(),
      });
    }

    if (body.action === "create_label") {
      const label = await createShippingLabelForOrder(body.orderId);
      return NextResponse.json({
        ok: true,
        label,
        orders: getOrders(),
      });
    }

    if (body.action === "reprint_order") {
      const orig = getOrderById(body.orderId);
      if (!orig) {
        return NextResponse.json(
          { ok: false, error: `Order not found: ${body.orderId}` },
          { status: 404 }
        );
      }

      const ts = Date.now();
      const newOrderId = `ORD-RP-${String(ts).slice(-7)}`;
      const newOrderNum = `${sanitizeIdentifier(orig.order_number, 32)}-RP`;
      const { orderDate, shipByDate } = getOrderDatePair(new Date());
      const reason = body.reason?.trim() || "";
      const note = `Reprint of #${orig.order_number}${reason ? ` — ${reason}` : ""}`;

      const d = getDb();
      d.prepare(
        `INSERT INTO orders (
          id, order_number, source_channel, shop_name, buyer_name, buyer_email,
          shipping_name, shipping_street1, shipping_city, shipping_state, shipping_zip, shipping_country,
          product_id, product_type, item_title, material, is_sample,
          customer_w_in, customer_h_in, prod_w_in, prod_h_in, rolls_count, quantity,
          crop_x, crop_y, personalization_text, saturation_boost, total_usd,
          payment_status, payment_method, stage, operator_notes, ship_by_date, order_date, created_at
        ) VALUES (?, ?, 'MANUAL', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'PAID', 'Reprint (Operator)', 'NEW', ?, ?, ?, ?)`
      ).run(
        newOrderId,
        newOrderNum,
        orig.shop_name,
        orig.buyer_name,
        orig.buyer_email,
        orig.shipping_name,
        orig.shipping_street1,
        orig.shipping_city,
        orig.shipping_state,
        orig.shipping_zip,
        orig.shipping_country,
        orig.product_id,
        orig.product_type,
        orig.item_title,
        orig.material,
        orig.is_sample,
        orig.customer_w_in,
        orig.customer_h_in,
        orig.prod_w_in,
        orig.prod_h_in,
        orig.rolls_count,
        orig.quantity,
        orig.crop_x,
        orig.crop_y,
        orig.personalization_text,
        orig.saturation_boost,
        note,
        orig.ship_by_date ? shipByDate : shipByDate,
        orderDate,
        Math.floor(ts / 1000)
      );

      for (const it of orig.items ?? []) {
        insertOrderItem({
          ...it,
          id: `${newOrderId}-item-${it.item_index}`,
          order_id: newOrderId,
          unit_price_usd: 0,
          print_file: null,
          raster_file: null,
          preview_file: null,
          qc_summary_json: null,
          stage: "NEW",
          created_at: Math.floor(ts / 1000),
        });
      }
      recomputeOrderMatchSummary(newOrderId);

      return NextResponse.json({
        ok: true,
        order: getOrderById(newOrderId),
        orders: getOrders(),
      });
    }

    if (body.action === "update_details") {
      const existing = getOrderById(body.orderId);
      if (!existing) {
        return NextResponse.json(
          { ok: false, error: `Order not found: ${body.orderId}` },
          { status: 404 }
        );
      }

      const allowedProofStatuses = ["NOT_REQUIRED", "DRAFT", "APPROVED"];
      const nextWoodRev =
        body.wood_revision !== undefined
          ? sanitizeIdentifier(body.wood_revision, 16)
          : existing.wood_revision;
      const nextProofStatus =
        body.wood_proof_status &&
        allowedProofStatuses.includes(body.wood_proof_status)
          ? body.wood_proof_status
          : existing.wood_proof_status;

      const d = getDb();
      d.prepare(
        `UPDATE orders
         SET buyer_name = ?,
             buyer_email = ?,
             shipping_name = ?,
             shipping_street1 = ?,
             shipping_city = ?,
             shipping_state = ?,
             shipping_zip = ?,
             shipping_country = ?,
             personalization_text = ?,
             operator_notes = ?,
             wood_revision = ?,
             wood_proof_status = ?,
             ship_by_date = ?
         WHERE id = ?`
      ).run(
        body.buyer_name?.trim() || existing.buyer_name,
        body.buyer_email !== undefined ? body.buyer_email.trim() : existing.buyer_email,
        body.shipping_name?.trim() || existing.shipping_name,
        body.shipping_street1 !== undefined
          ? body.shipping_street1.trim()
          : existing.shipping_street1,
        body.shipping_city !== undefined
          ? body.shipping_city.trim()
          : existing.shipping_city,
        body.shipping_state !== undefined
          ? body.shipping_state.trim()
          : existing.shipping_state,
        body.shipping_zip !== undefined
          ? body.shipping_zip.trim()
          : existing.shipping_zip,
        body.shipping_country !== undefined
          ? body.shipping_country.trim() || "US"
          : existing.shipping_country,
        body.personalization_text !== undefined
          ? body.personalization_text.trim()
          : existing.personalization_text,
        body.operator_notes !== undefined
          ? body.operator_notes.trim()
          : existing.operator_notes,
        nextWoodRev,
        nextProofStatus,
        body.ship_by_date?.trim() || existing.ship_by_date,
        existing.id
      );

      return NextResponse.json({
        ok: true,
        order: getOrderById(existing.id),
        orders: getOrders(),
      });
    }

    if (body.action === "update_stage") {
      if (!isValidStage(body.stage)) {
        return NextResponse.json(
          { ok: false, error: `Invalid stage: ${String(body.stage)}` },
          { status: 400 }
        );
      }
      const d = getDb();
      d.prepare("UPDATE orders SET stage = ? WHERE id = ?").run(
        body.stage,
        body.orderId
      );
      return NextResponse.json({
        ok: true,
        orders: getOrders(),
      });
    }

    return NextResponse.json(
      { ok: false, error: "Unknown action." },
      { status: 400 }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "Order operation failed.") },
      { status: 500 }
    );
  }
}
