import { NextResponse } from "next/server";
import { getOrders, getPricingConfig } from "@/lib/db";
import { calculateOrderProfit } from "@/lib/pricing";
import { enforceApiSecurity } from "@/lib/security";

export async function GET(req: Request) {
  const denied = enforceApiSecurity(req, {
    requireSameOrigin: false,
    requireAdmin: true,
  });
  if (denied) return denied;

  const orders = getOrders();
  const pricingConfig = getPricingConfig();
  const usdTryRate = pricingConfig.cogs?.usdTryRate ?? 36.0;

  const orderProfits = orders.map((order) => {
    const items = order.items ?? [];
    const explicitItemsCostUsd = items.reduce((sum, item) => {
      if (!item.unit_cost || item.unit_cost <= 0) return sum;
      const unitUsd =
        item.cost_currency === "TRY"
          ? item.unit_cost / Math.max(usdTryRate, 1)
          : item.unit_cost;
      return sum + unitUsd * Math.max(1, item.quantity);
    }, 0);
    const shipmentCount = Math.max(1, order.shipments?.length ?? 1);

    const p = calculateOrderProfit(order, pricingConfig, {
      explicitItemsCostUsd: explicitItemsCostUsd > 0 ? explicitItemsCostUsd : undefined,
      shipmentCount,
    });
    return {
      id: order.id,
      order_number: order.order_number,
      order_date: order.order_date,
      buyer_name: order.buyer_name,
      product_type: order.product_type,
      source_channel: order.source_channel,
      stage: order.stage,
      is_sample: order.is_sample === 1,
      ...p,
    };
  });

  let totalRevenueUsd = 0;
  let totalMaterialCostUsd = 0;
  let totalShippingCostUsd = 0;
  let totalStripeFeesUsd = 0;
  let totalCostUsd = 0;
  let netProfitUsd = 0;
  let paidOrders = 0;
  let reprintOrders = 0;
  let shippedOrders = 0;

  const categoryMap = new Map<
    string,
    { productType: string; orders: number; revenueUsd: number; totalCostUsd: number; netProfitUsd: number }
  >();
  const channelMap = new Map<
    string,
    { channel: string; orders: number; revenueUsd: number; totalCostUsd: number; netProfitUsd: number }
  >();

  for (const row of orderProfits) {
    totalRevenueUsd += row.revenueUsd;
    totalMaterialCostUsd += row.materialCostUsd;
    totalShippingCostUsd += row.shippingCostUsd;
    totalStripeFeesUsd += row.stripeFeeUsd;
    totalCostUsd += row.totalCostUsd;
    netProfitUsd += row.netProfitUsd;

    if (row.isReprint) {
      reprintOrders += 1;
    } else {
      paidOrders += 1;
    }
    if (row.stage === "SHIPPED") {
      shippedOrders += 1;
    }

    const cat = categoryMap.get(row.product_type) ?? {
      productType: row.product_type,
      orders: 0,
      revenueUsd: 0,
      totalCostUsd: 0,
      netProfitUsd: 0,
    };
    cat.orders += 1;
    cat.revenueUsd += row.revenueUsd;
    cat.totalCostUsd += row.totalCostUsd;
    cat.netProfitUsd += row.netProfitUsd;
    categoryMap.set(row.product_type, cat);

    const ch = channelMap.get(row.source_channel) ?? {
      channel: row.source_channel,
      orders: 0,
      revenueUsd: 0,
      totalCostUsd: 0,
      netProfitUsd: 0,
    };
    ch.orders += 1;
    ch.revenueUsd += row.revenueUsd;
    ch.totalCostUsd += row.totalCostUsd;
    ch.netProfitUsd += row.netProfitUsd;
    channelMap.set(row.source_channel, ch);
  }

  const byCategory = Array.from(categoryMap.values())
    .map((c) => ({
      ...c,
      revenueUsd: +c.revenueUsd.toFixed(2),
      totalCostUsd: +c.totalCostUsd.toFixed(2),
      netProfitUsd: +c.netProfitUsd.toFixed(2),
      marginPercent:
        c.revenueUsd > 0 ? +((c.netProfitUsd / c.revenueUsd) * 100).toFixed(1) : 0,
    }))
    .sort((a, b) => b.revenueUsd - a.revenueUsd);

  const byChannel = Array.from(channelMap.values())
    .map((c) => ({
      ...c,
      revenueUsd: +c.revenueUsd.toFixed(2),
      totalCostUsd: +c.totalCostUsd.toFixed(2),
      netProfitUsd: +c.netProfitUsd.toFixed(2),
      marginPercent:
        c.revenueUsd > 0 ? +((c.netProfitUsd / c.revenueUsd) * 100).toFixed(1) : 0,
    }))
    .sort((a, b) => b.revenueUsd - a.revenueUsd);

  return NextResponse.json({
    ok: true,
    summary: {
      totalOrders: orderProfits.length,
      paidOrders,
      reprintOrders,
      shippedOrders,
      totalRevenueUsd: +totalRevenueUsd.toFixed(2),
      totalMaterialCostUsd: +totalMaterialCostUsd.toFixed(2),
      totalShippingCostUsd: +totalShippingCostUsd.toFixed(2),
      totalStripeFeesUsd: +totalStripeFeesUsd.toFixed(2),
      totalCostUsd: +totalCostUsd.toFixed(2),
      netProfitUsd: +netProfitUsd.toFixed(2),
      overallMarginPercent:
        totalRevenueUsd > 0 ? +((netProfitUsd / totalRevenueUsd) * 100).toFixed(1) : 0,
      avgOrderValueUsd:
        paidOrders > 0 ? +(totalRevenueUsd / paidOrders).toFixed(2) : 0,
    },
    byCategory,
    byChannel,
    orderProfits,
  });
}
