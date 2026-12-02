"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useToast } from "@/components/ToastProvider";

interface AnalyticsSummary {
  totalOrders: number;
  paidOrders: number;
  reprintOrders: number;
  shippedOrders: number;
  totalRevenueUsd: number;
  totalMaterialCostUsd: number;
  totalShippingCostUsd: number;
  totalStripeFeesUsd: number;
  totalCostUsd: number;
  netProfitUsd: number;
  overallMarginPercent: number;
  avgOrderValueUsd: number;
}

interface BreakdownRow {
  productType?: string;
  channel?: string;
  orders: number;
  revenueUsd: number;
  totalCostUsd: number;
  netProfitUsd: number;
  marginPercent: number;
}

interface OrderProfitRow {
  id: string;
  order_number: string;
  order_date: string;
  buyer_name: string;
  product_type: string;
  source_channel: string;
  stage: string;
  is_sample: boolean;
  isReprint: boolean;
  revenueUsd: number;
  materialCostUsd: number;
  shippingCostUsd: number;
  stripeFeeUsd: number;
  totalCostUsd: number;
  netProfitUsd: number;
  marginPercent: number;
}

function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export default function AnalyticsPage() {
  const toast = useToast();
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [byCategory, setByCategory] = useState<BreakdownRow[]>([]);
  const [byChannel, setByChannel] = useState<BreakdownRow[]>([]);
  const [orderProfits, setOrderProfits] = useState<OrderProfitRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/analytics")
      .then((r) => r.json())
      .then((data) => {
        if (!active || !data?.ok) return;
        setSummary(data.summary);
        setByCategory(data.byCategory ?? []);
        setByChannel(data.byChannel ?? []);
        setOrderProfits(data.orderProfits ?? []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleExportCsv = () => {
    if (orderProfits.length === 0) return;
    const headers = [
      "Order #",
      "Order Date",
      "Customer",
      "Category",
      "Channel",
      "Stage",
      "Reprint",
      "Revenue (USD)",
      "Material COGS (USD)",
      "Shipping COGS (USD)",
      "Stripe Fee (USD)",
      "Total Cost (USD)",
      "Net Profit (USD)",
      "Margin %",
    ];
    const rows = orderProfits.map((r) =>
      [
        r.order_number,
        r.order_date,
        r.buyer_name,
        r.product_type,
        r.source_channel,
        r.stage,
        r.isReprint ? "YES" : "NO",
        r.revenueUsd.toFixed(2),
        r.materialCostUsd.toFixed(2),
        r.shippingCostUsd.toFixed(2),
        r.stripeFeeUsd.toFixed(2),
        r.totalCostUsd.toFixed(2),
        r.netProfitUsd.toFixed(2),
        r.marginPercent.toFixed(1),
      ]
        .map(escapeCsvCell)
        .join(",")
    );
    const csv = [headers.map(escapeCsvCell).join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `podfinch-pnl-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Exported P&L report CSV.");
  };

  if (loading || !summary) {
    return (
      <div className="py-16 text-center text-xs text-[#6a6a64]">
        Loading revenue &amp; COGS analytics...
      </div>
    );
  }

  const maxCatRevenue = Math.max(
    1,
    ...byCategory.map((c) => Math.max(c.revenueUsd, c.totalCostUsd))
  );
  const maxChannelRevenue = Math.max(
    1,
    ...byChannel.map((c) => Math.max(c.revenueUsd, c.totalCostUsd))
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-sm border border-[#dcd9ce] bg-white p-6">
        <div>
          <h1 className="text-xl font-bold text-[#1b1b19]">
            Unit Economics, COGS &amp; Net Profit Analytics
          </h1>
          <p className="mt-1 text-xs text-[#6a6a64]">
            Live P&amp;L across custom wallpaper sq.ft, 6mm MDF wood wall decor,
            stickers, posters, shipping estimates, payment fees, and $0
            reprints.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/settings"
            className="rounded-sm border border-[#dcd9ce] bg-white px-4 py-2 text-xs font-bold text-[#1b1b19] hover:bg-[#ebe9e1]"
          >
            Adjust COGS in Settings &rarr;
          </Link>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={orderProfits.length === 0}
            className="rounded-sm bg-[#232a1c] px-4 py-2 text-xs font-bold text-white hover:bg-[#2f3826] disabled:opacity-50"
          >
            Export P&amp;L CSV
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-sm border border-[#dcd9ce] bg-white p-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#6a6a64]">
            Gross Revenue
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-[#1b1b19]">
            ${summary.totalRevenueUsd.toFixed(2)}
          </div>
          <div className="mt-1 text-[11px] text-[#6a6a64]">
            {summary.paidOrders} paid orders &middot; Avg $
            {summary.avgOrderValueUsd.toFixed(2)}
          </div>
        </div>

        <div className="rounded-sm border border-[#dcd9ce] bg-white p-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#6a6a64]">
            Total COGS + Shipping + Fees
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-[#1b1b19]">
            ${summary.totalCostUsd.toFixed(2)}
          </div>
          <div className="mt-1 text-[11px] text-[#6a6a64]">
            Mat ${summary.totalMaterialCostUsd.toFixed(2)} &middot; Ship $
            {summary.totalShippingCostUsd.toFixed(2)} &middot; Fees $
            {summary.totalStripeFeesUsd.toFixed(2)}
          </div>
        </div>

        <div className="rounded-sm border border-[#dcd9ce] bg-white p-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#6a6a64]">
            Estimated Net Profit
          </div>
          <div
            className={`mt-1.5 text-2xl font-extrabold ${
              summary.netProfitUsd >= 0 ? "text-emerald-800" : "text-red-700"
            }`}
          >
            ${summary.netProfitUsd.toFixed(2)}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-[#4a4943]">
            {summary.overallMarginPercent.toFixed(1)}% Net Margin
          </div>
        </div>

        <div className="rounded-sm border border-[#dcd9ce] bg-white p-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#6a6a64]">
            Reprints ($0 Orders)
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-amber-800">
            {summary.reprintOrders}
          </div>
          <div className="mt-1 text-[11px] text-[#6a6a64]">
            {summary.shippedOrders} of {summary.totalOrders} total orders shipped
          </div>
        </div>
      </div>

      {/* Category & Channel Horizontal Bars */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-sm border border-[#dcd9ce] bg-white p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#1b1b19] border-b border-[#ebe9e1] pb-2">
            Revenue &amp; Net Profit by Product Category
          </h2>
          {byCategory.length === 0 ? (
            <div className="text-xs text-[#6a6a64]">No order data yet.</div>
          ) : (
            <div className="space-y-3">
              {byCategory.map((row) => (
                <div key={row.productType} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between font-semibold">
                    <span className="text-[#1b1b19]">
                      {row.productType}{" "}
                      <span className="text-[10px] font-normal text-[#6a6a64]">
                        ({row.orders} orders)
                      </span>
                    </span>
                    <span className="text-[#1b1b19]">
                      ${row.revenueUsd.toFixed(2)} rev &middot;{" "}
                      <span
                        className={
                          row.netProfitUsd >= 0
                            ? "text-emerald-800"
                            : "text-red-700"
                        }
                      >
                        ${row.netProfitUsd.toFixed(2)} ({row.marginPercent}%)
                      </span>
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#ebe9e1]">
                    <div
                      className="h-full rounded-full bg-[#232a1c]"
                      style={{
                        width: `${Math.max(
                          3,
                          (row.revenueUsd / maxCatRevenue) * 100
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-sm border border-[#dcd9ce] bg-white p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#1b1b19] border-b border-[#ebe9e1] pb-2">
            Revenue &amp; Net Profit by Sales Channel
          </h2>
          {byChannel.length === 0 ? (
            <div className="text-xs text-[#6a6a64]">No order data yet.</div>
          ) : (
            <div className="space-y-3">
              {byChannel.map((row) => (
                <div key={row.channel} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between font-semibold">
                    <span className="text-[#1b1b19]">
                      {row.channel}{" "}
                      <span className="text-[10px] font-normal text-[#6a6a64]">
                        ({row.orders} orders)
                      </span>
                    </span>
                    <span className="text-[#1b1b19]">
                      ${row.revenueUsd.toFixed(2)} rev &middot;{" "}
                      <span
                        className={
                          row.netProfitUsd >= 0
                            ? "text-emerald-800"
                            : "text-red-700"
                        }
                      >
                        ${row.netProfitUsd.toFixed(2)} ({row.marginPercent}%)
                      </span>
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#ebe9e1]">
                    <div
                      className="h-full rounded-full bg-[#84e12e]"
                      style={{
                        width: `${Math.max(
                          3,
                          (row.revenueUsd / maxChannelRevenue) * 100
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Per-Order P&L Ledger */}
      <div className="rounded-sm border border-[#dcd9ce] bg-white p-5 space-y-3">
        <div className="flex items-center justify-between border-b border-[#ebe9e1] pb-2">
          <h2 className="text-sm font-bold text-[#1b1b19]">
            Per-Order Profit &amp; Loss Ledger ({orderProfits.length} Orders)
          </h2>
          <Link
            href="/orders"
            className="text-xs font-bold text-[#232a1c] underline"
          >
            Manage Orders &rarr;
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#ebe9e1] text-[10px] uppercase tracking-wider text-[#6a6a64]">
              <tr>
                <th className="py-2 pr-3">Order #</th>
                <th className="py-2 px-3">Customer</th>
                <th className="py-2 px-3">Category</th>
                <th className="py-2 px-3">Channel</th>
                <th className="py-2 px-3 text-right">Revenue</th>
                <th className="py-2 px-3 text-right">Mat. COGS</th>
                <th className="py-2 px-3 text-right">Ship</th>
                <th className="py-2 px-3 text-right">Fee</th>
                <th className="py-2 px-3 text-right">Net Profit</th>
                <th className="py-2 pl-3 text-right">Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f5f5f2]">
              {orderProfits.map((row) => (
                <tr key={row.id} className="hover:bg-[#faf9f6]">
                  <td className="py-2 pr-3 font-mono font-bold text-[#1b1b19]">
                    {row.order_number}
                    {row.isReprint && (
                      <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-900">
                        REPRINT
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-[#4a4943]">{row.buyer_name}</td>
                  <td className="py-2 px-3 text-[#4a4943]">{row.product_type}</td>
                  <td className="py-2 px-3 text-[11px] text-[#6a6a64]">
                    {row.source_channel}
                  </td>
                  <td className="py-2 px-3 text-right font-semibold">
                    ${row.revenueUsd.toFixed(2)}
                  </td>
                  <td className="py-2 px-3 text-right text-[#6a6a64]">
                    ${row.materialCostUsd.toFixed(2)}
                  </td>
                  <td className="py-2 px-3 text-right text-[#6a6a64]">
                    ${row.shippingCostUsd.toFixed(2)}
                  </td>
                  <td className="py-2 px-3 text-right text-[#6a6a64]">
                    ${row.stripeFeeUsd.toFixed(2)}
                  </td>
                  <td
                    className={`py-2 px-3 text-right font-bold ${
                      row.netProfitUsd >= 0
                        ? "text-emerald-800"
                        : "text-red-700"
                    }`}
                  >
                    ${row.netProfitUsd.toFixed(2)}
                  </td>
                  <td className="py-2 pl-3 text-right text-[#4a4943]">
                    {row.marginPercent.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
