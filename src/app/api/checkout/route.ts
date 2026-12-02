import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import Stripe from "stripe";
import {
  getCatalogVariants,
  getChannelMappings,
  getDb,
  getIntegrationSettings,
  getOrderDatePair,
  getPricingConfig,
  getProductByIdOrSlug,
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
} from "@/lib/pricing";
import { generateProductionPackageForOrder } from "@/lib/production";
import {
  assertPathWithinDir,
  enforceApiSecurity,
  safeErrorMessage,
} from "@/lib/security";
import { matchOrderLineItem } from "@/lib/skuMatcher";

interface CheckoutLineInput {
  productId: string;
  material?: MaterialCode;
  isSample?: boolean;
  enteredWidthIn: number;
  enteredHeightIn: number;
  cropX?: number;
  cropY?: number;
  personalizationText?: string;
  quantity?: number;
  uploadedPrintFile?: string;
}

export async function POST(req: Request) {
  const denied = enforceApiSecurity(req, {
    requireSameOrigin: true,
    requireAdmin: false,
  });
  if (denied) return denied;
  try {
    const body = (await req.json()) as CheckoutLineInput & {
      items?: CheckoutLineInput[];
      buyerName: string;
      buyerEmail: string;
      street1: string;
      city: string;
      state: string;
      zip: string;
      country?: string;
    };

    const rawLines: CheckoutLineInput[] =
      Array.isArray(body.items) && body.items.length > 0
        ? body.items
        : body.productId
          ? [body]
          : [];

    if (rawLines.length === 0) {
      return NextResponse.json(
        { ok: false, error: "At least one checkout item is required." },
        { status: 400 }
      );
    }
    if (rawLines.length > 20) {
      return NextResponse.json(
        { ok: false, error: "Cart checkout supports at most 20 items at once." },
        { status: 400 }
      );
    }

    const pricingConfig = getPricingConfig();
    const integrations = getIntegrationSettings();
    const allProducts = getProducts();
    const allVariants = getCatalogVariants();
    const allMappings = getChannelMappings();

    const orderNum = String(crypto.randomInt(4240000000, 4249000000));
    const orderId = `ORD-${orderNum}`;
    const nowTs = Math.floor(Date.now() / 1000);
    const { orderDate, shipByDate } = getOrderDatePair(new Date());

    const stripeSecret = integrations.stripe_secret_key?.trim() || "";
    const isStripeLive = stripeSecret.startsWith("sk_");

    const outDir = path.join(process.cwd(), "data", "outputs");
    const rawUploadName = body.uploadedPrintFile
      ? path.basename(body.uploadedPrintFile)
      : "";
    let validatedUploadPath: string | undefined;
    if (rawUploadName && rawUploadName.startsWith("UPLOAD-")) {
      const safePath = assertPathWithinDir(
        outDir,
        path.join(outDir, rawUploadName)
      );
      if (safePath && fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
        validatedUploadPath = safePath;
      }
    }

    const builtItems: OrderItemRecord[] = [];
    const stripeLineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [];
    let orderCropX = 0.5;
    let orderCropY = 0.5;
    let totalUsd = 0;

    for (let idx = 0; idx < rawLines.length; idx++) {
      const line = rawLines[idx];
      const product = getProductByIdOrSlug(line.productId);
      if (!product) {
        return NextResponse.json(
          { ok: false, error: `Product not found: ${line.productId}` },
          { status: 404 }
        );
      }

      const rawQty = Number(line.quantity ?? 1);
      if (
        !Number.isFinite(rawQty) ||
        !Number.isInteger(rawQty) ||
        rawQty < 1 ||
        rawQty > 500
      ) {
        return NextResponse.json(
          { ok: false, error: "Quantity must be an integer between 1 and 500." },
          { status: 400 }
        );
      }
      const qty = rawQty;

      const rawW = Number(line.enteredWidthIn);
      const rawH = Number(line.enteredHeightIn);
      const isSampleWall =
        (product.product_type === "WALL_MURAL" ||
          product.product_type === "SEAMLESS_ROLL") &&
        Boolean(line.isSample);

      if (!isSampleWall && (!Number.isFinite(rawW) || rawW <= 0 || rawW > 1000)) {
        return NextResponse.json(
          { ok: false, error: "Width must be a valid positive number." },
          { status: 400 }
        );
      }
      if (
        !isSampleWall &&
        product.product_type !== "WOOD_SIGN" &&
        (!Number.isFinite(rawH) || rawH <= 0 || rawH > 1000)
      ) {
        return NextResponse.json(
          { ok: false, error: "Height must be a valid positive number." },
          { status: 400 }
        );
      }

      let prodW = rawW;
      let prodH = rawH;
      let rollsCount = 1;
      let unitPriceUsd = 49;
      let materialCode: MaterialCode = line.material || "textured_peel_stick";

      if (product.product_type === "WOOD_SIGN") {
        materialCode = "mdf_6mm";
        const woodCalc = calculateWoodSignOrder({
          widthIn: rawW,
          aspectRatio: product.aspect_ratio || 1.59,
          config: pricingConfig,
        });
        if (!woodCalc.fitsShippingBox) {
          return NextResponse.json(
            {
              ok: false,
              error: `Selected dimensions (${woodCalc.widthIn}" × ${woodCalc.heightIn}") exceed the maximum shipping box limit (30" × 46").`,
            },
            { status: 400 }
          );
        }
        prodW = woodCalc.widthIn;
        prodH = woodCalc.heightIn;
        unitPriceUsd = woodCalc.salePriceUsd;
      } else if (
        product.product_type === "STICKER" ||
        product.product_type === "POSTER"
      ) {
        materialCode =
          product.product_type === "STICKER"
            ? "vinyl_sticker"
            : "archival_poster";
        const spCalc = calculateStickerOrPosterOrder({
          productType: product.product_type,
          widthIn: rawW,
          heightIn: rawH,
          config: pricingConfig,
        });
        prodW = spCalc.widthIn;
        prodH = spCalc.heightIn;
        rollsCount = 1;
        unitPriceUsd = spCalc.salePriceUsd;
      } else {
        const wallCalc = calculateWallpaperOrder({
          productType: product.product_type,
          enteredWidthIn: rawW,
          enteredHeightIn: rawH,
          material: materialCode,
          isSample: isSampleWall,
          config: pricingConfig,
        });
        prodW = wallCalc.productionWidthIn;
        prodH = wallCalc.productionHeightIn;
        rollsCount = wallCalc.rollsRequired;
        unitPriceUsd = wallCalc.salePriceUsd;
      }

      if (idx === 0) {
        orderCropX = Number.isFinite(line.cropX) ? Number(line.cropX) : 0.5;
        orderCropY = Number.isFinite(line.cropY) ? Number(line.cropY) : 0.5;
      }

      totalUsd += unitPriceUsd * qty;
      const persText = (line.personalizationText ?? "").trim();

      const skuMatch = matchOrderLineItem(
        {
          orderedSku: product.sku || "",
          itemTitle: product.title,
          variationText: `${isSampleWall ? "Sample" : `${prodW}x${prodH}`} ${materialCode}`,
        },
        {
          products: allProducts,
          variants: allVariants,
          mappings: allMappings,
        }
      );

      builtItems.push({
        id: `${orderId}-item-${idx + 1}`,
        order_id: orderId,
        item_index: idx + 1,
        ordered_sku: product.sku || "",
        external_listing_id: "",
        variant_sku: skuMatch.variantSku,
        product_id: product.id,
        sku_match_status: "EXACT",
        product_type: product.product_type,
        item_title: product.title,
        variation_text: isSampleWall
          ? 'Sample 20"x15"'
          : `${prodW}"x${prodH}" · ${materialCode}`,
        material: materialCode,
        is_sample: isSampleWall ? 1 : 0,
        customer_w_in: isSampleWall ? 20 : rawW,
        customer_h_in: isSampleWall ? 15 : rawH,
        prod_w_in: prodW,
        prod_h_in: prodH,
        rolls_count: rollsCount,
        quantity: qty,
        personalization_text: persText,
        unit_price_usd: unitPriceUsd,
        unit_cost: skuMatch.unitCost,
        cost_currency: skuMatch.costCurrency as CostCurrency,
        facility:
          product.product_type === "WOOD_SIGN" ? "TURKEY_MDF" : "HOUSTON_US",
        print_file: null,
        raster_file: null,
        preview_file: null,
        qc_summary_json: null,
        stage: "NEW",
        created_at: nowTs,
      });

      const desc =
        product.product_type === "WOOD_SIGN"
          ? `6mm Wood Wall Decor · Text: ${persText || "CUSTOM"}`
          : product.product_type === "STICKER"
            ? `Custom Vinyl Sticker (${prodW}"W × ${prodH}"H)`
            : product.product_type === "POSTER"
              ? `Fine Art Poster (${prodW}"W × ${prodH}"H)`
              : isSampleWall
                ? '20" × 15" Printed Wallpaper Sample'
                : `Calculated 23" Multiple: ${prodW}"W × ${prodH}"H (${rollsCount} panels) · Material: ${materialCode}`;

      stripeLineItems.push({
        price_data: {
          currency: "usd",
          unit_amount: Math.round(unitPriceUsd * 100),
          product_data: {
            name: `${product.title} (${prodW}" × ${prodH}")`,
            description: desc,
          },
        },
        quantity: qty,
      });
    }

    const primary = builtItems[0];
    const finalTotalUsd = Number(totalUsd.toFixed(2));
    const totalQty = builtItems.reduce((acc, it) => acc + it.quantity, 0);

    const d = getDb();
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
      ) VALUES (?, ?, 'STOREFRONT_STRIPE', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 15, ?, ?, ?, 'NEW', ?, '', 'EXACT', ?, ?, ?, ?, ?)`
    ).run(
      orderId,
      orderNum,
      integrations.shop_name || "AlpWallStudio",
      body.buyerName || "Valued Customer",
      body.buyerEmail || "customer@example.com",
      body.buyerName || "Valued Customer",
      body.street1 || "110 Powe Dr.",
      body.city || "WINCHESTER",
      body.state || "KY",
      body.zip || "40391",
      body.country || "US",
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
      totalQty,
      orderCropX,
      orderCropY,
      primary.personalization_text,
      finalTotalUsd,
      isStripeLive ? "PENDING" : "PAID",
      isStripeLive ? "Stripe Checkout (Pending)" : "Stripe Sandbox (Local)",
      primary.ordered_sku,
      primary.variant_sku,
      builtItems.length,
      shipByDate,
      orderDate,
      nowTs
    );

    for (const item of builtItems) {
      insertOrderItem(item);
    }

    if (isStripeLive) {
      try {
        const stripe = new Stripe(stripeSecret);
        const origin =
          process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "") ||
          new URL(req.url).origin;

        const session = await stripe.checkout.sessions.create({
          payment_method_types: ["card"],
          mode: "payment",
          customer_email: body.buyerEmail || undefined,
          line_items: stripeLineItems,
          metadata: {
            order_id: orderId,
            order_number: orderNum,
            prod_w_in: String(primary.prod_w_in),
            prod_h_in: String(primary.prod_h_in),
            rolls_count: String(primary.rolls_count),
            material: primary.material,
            uploaded_print_file: validatedUploadPath ? rawUploadName : "",
          },
          success_url: `${origin}/orders?highlight=${encodeURIComponent(orderId)}&stripe=success`,
          cancel_url: `${origin}/?canceled=${encodeURIComponent(orderId)}`,
        });

        d.prepare("UPDATE orders SET stripe_session_id = ? WHERE id = ?").run(
          session.id,
          orderId
        );

        return NextResponse.json({
          ok: true,
          mode: "STRIPE_LIVE_SESSION",
          orderId,
          totalUsd: finalTotalUsd,
          itemCount: builtItems.length,
          checkoutUrl: session.url,
        });
      } catch (stripeErr) {
        d.prepare("DELETE FROM order_items WHERE order_id = ?").run(orderId);
        d.prepare("DELETE FROM orders WHERE id = ? AND payment_status = 'PENDING'").run(
          orderId
        );
        throw stripeErr;
      }
    }

    const prodPackage = await generateProductionPackageForOrder(orderId, {
      fullRes: false,
      uploadedFilePath: validatedUploadPath,
    });

    return NextResponse.json({
      ok: true,
      mode: "STRIPE_SANDBOX_DIRECT",
      orderId,
      totalUsd: finalTotalUsd,
      itemCount: builtItems.length,
      redirectUrl: `/orders?highlight=${encodeURIComponent(orderId)}`,
      production: prodPackage,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "Checkout failed.") },
      { status: 500 }
    );
  }
}
