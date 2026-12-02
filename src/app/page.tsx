"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  DEFAULT_PRICING_CONFIG,
  WALLPAPER_MATERIALS,
  type CatalogCategory,
  type MaterialCode,
  type PricingFormulaConfig,
  type ProductType,
} from "@/lib/pricing";
import type { OrderRecord, ProductRecord } from "@/lib/db";
import { ProductStudioModal } from "@/components/ProductStudioModal";

const CATEGORY_PILLS: { id: CatalogCategory; label: string }[] = [
  { id: "WALLPAPER", label: "Wallpaper" },
  { id: "WOOD_WALL_DECOR", label: "Wood wall decor" },
  { id: "STICKER", label: "Sticker" },
  { id: "POSTER", label: "Poster" },
];

const PRODUCT_BADGE_MAP: Record<ProductType, string> = {
  WALL_MURAL: "MURAL",
  SEAMLESS_ROLL: "SEAMLESS",
  WOOD_SIGN: "WOOD SIGN",
  STICKER: "STICKER",
  POSTER: "POSTER",
};

function getCategoryForProductType(pt: ProductType): CatalogCategory {
  if (pt === "WOOD_SIGN") return "WOOD_WALL_DECOR";
  if (pt === "STICKER") return "STICKER";
  if (pt === "POSTER") return "POSTER";
  return "WALLPAPER";
}

function orderNeedsAttention(o: OrderRecord): boolean {
  if (o.stage === "SHIPPED") return false;
  return (
    !o.print_file ||
    !o.receipt_file ||
    !o.label_file ||
    o.payment_status === "PENDING" ||
    o.sku_match_status === "UNMATCHED" ||
    o.sku_match_status === "SUGGESTED"
  );
}

function DashboardContent() {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [shopName, setShopName] = useState<string>("AlpWallStudio");
  const [pricingConfig, setPricingConfig] = useState<PricingFormulaConfig>(
    DEFAULT_PRICING_CONFIG
  );
  const [stripeLive, setStripeLive] = useState(false);
  const [shippoLive, setShippoLive] = useState(false);
  const [netProfitUsd, setNetProfitUsd] = useState<number | null>(null);
  const [variantCount, setVariantCount] = useState<number>(0);

  const [activeCategory, setActiveCategory] =
    useState<CatalogCategory>("WALLPAPER");
  const [selectedMaterial, setSelectedMaterial] = useState<MaterialCode>(
    "traditional_nonwoven"
  );
  const [carouselIndex, setCarouselIndex] = useState(0);

  const [studioOpen, setStudioOpen] = useState(false);
  const [studioProduct, setStudioProduct] = useState<ProductRecord | null>(
    null
  );

  const loadDashboard = () => {
    Promise.all([
      fetch("/api/catalog").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/orders").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/settings").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/analytics").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/catalog/variants").then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([catData, ordData, setData, anaData, varData]) => {
        if (catData) {
          setProducts(catData.products ?? []);
          if (catData.pricingConfig) setPricingConfig(catData.pricingConfig);
          if (catData.shopName) setShopName(catData.shopName);
        }
        if (ordData?.orders) {
          setOrders(ordData.orders);
        }
        if (anaData?.summary) {
          setNetProfitUsd(Number(anaData.summary.netProfitUsd ?? 0));
        }
        if (varData?.variants) {
          setVariantCount(varData.variants.length);
        }
        if (setData?.integrations) {
          if (setData.integrations.shop_name) {
            setShopName(setData.integrations.shop_name);
          }
          setStripeLive(
            Boolean(setData.integrations.secretStatus?.stripe_secret_key)
          );
          setShippoLive(
            Boolean(setData.integrations.secretStatus?.goshippo_api_token)
          );
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const kpis = useMemo(() => {
    const actionQueue = orders
      .filter(orderNeedsAttention)
      .sort((a, b) => a.created_at - b.created_at);
    const inProduction = orders.filter(
      (o) =>
        o.stage === "FILES_GENERATED" || o.stage === "UPLOADED_KAYRAPRINTS"
    ).length;
    const readyToShip = orders.filter(
      (o) => o.stage === "LABEL_CREATED"
    ).length;
    const unmatchedSkuCount = orders.filter(
      (o) =>
        o.sku_match_status === "UNMATCHED" || o.sku_match_status === "SUGGESTED"
    ).length;
    const totalRevenue = orders.reduce((acc, o) => acc + o.total_usd, 0);
    const avgOrder = orders.length > 0 ? totalRevenue / orders.length : 0;

    return {
      actionQueue,
      needsAttentionCount: actionQueue.length,
      unmatchedSkuCount,
      inProduction,
      readyToShip,
      totalOrders: orders.length,
      totalRevenue,
      avgOrder,
    };
  }, [orders]);

  const categoryProducts = useMemo(
    () =>
      products.filter(
        (p) => getCategoryForProductType(p.product_type) === activeCategory
      ),
    [products, activeCategory]
  );

  const visibleCards = useMemo(() => {
    if (categoryProducts.length <= 4) return categoryProducts;
    const result: ProductRecord[] = [];
    for (let i = 0; i < 4; i++) {
      result.push(
        categoryProducts[(carouselIndex + i) % categoryProducts.length]
      );
    }
    return result;
  }, [categoryProducts, carouselIndex]);

  const activeWallpaperMat = useMemo(
    () =>
      WALLPAPER_MATERIALS.find((m) => m.code === selectedMaterial) ??
      WALLPAPER_MATERIALS[0],
    [selectedMaterial]
  );

  const activeMatMultiplier =
    pricingConfig.materialMultipliers[activeWallpaperMat.code] ?? 1.0;
  const activeSqFtSale = (
    pricingConfig.baseSqFtRateUsd *
    activeMatMultiplier *
    (1 - pricingConfig.discountPercent / 100)
  ).toFixed(2);
  const minWoodSale = (
    (pricingConfig.woodSignTiers[0]?.listPriceUsd ?? 58) *
    (1 - pricingConfig.discountPercent / 100)
  ).toFixed(2);

  const openDesigner = (prod: ProductRecord) => {
    setStudioProduct(prod);
    setStudioOpen(true);
  };

  return (
    <div className="space-y-7">
      {/* 1. Operational Header */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-extrabold tracking-tight text-[#1b1b19]">
              {shopName} Operations
            </h1>
            <span className="rounded-full border border-[#dcd9ce] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#4a4943]">
              Houston, TX 77096
            </span>
          </div>
          <p className="mt-1 text-xs text-[#6a6a64]">
            Monitor pending print bundles, resolve missing shipping labels, and
            launch custom 23&quot; wallpaper or CutContour jobs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/production"
            className="rounded-sm border border-[#dcd9ce] bg-white px-4 py-2 text-xs font-bold text-[#1b1b19] hover:bg-[#ebe9e1] transition"
          >
            Production Studio
          </Link>
          <button
            type="button"
            onClick={() => {
              if (products[0]) openDesigner(products[0]);
            }}
            className="rounded-sm bg-[#84e12e] px-4 py-2 text-xs font-bold text-[#1b1b19] hover:bg-[#74cc24] transition"
          >
            + Create Order
          </button>
        </div>
      </header>

      {/* Unmatched SKU Production Lock Warning Banner */}
      {kpis.unmatchedSkuCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-xs">
          <div>
            <span className="font-extrabold text-red-950">
              {kpis.unmatchedSkuCount} Order(s) Locked — Missing or Unmatched
              SKU:
            </span>{" "}
            <span className="text-red-900">
              Link catalog artwork or variant SKUs to prevent wrong prints and
              unlock fulfillment.
            </span>
          </div>
          <Link
            href="/orders?filter=unmatched_sku"
            className="rounded bg-red-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-red-800"
          >
            Resolve Unmatched SKUs &rarr;
          </Link>
        </div>
      )}

      {/* 2. Four Live KPI & Action Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link
          href="/orders?filter=action_required"
          className={`rounded-md border p-4 transition shadow-2xs ${
            kpis.needsAttentionCount > 0
              ? "border-amber-300 bg-amber-50/70 hover:border-amber-400"
              : "border-[#dcd9ce] bg-white hover:border-[#b9b5a6]"
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[#6a6a64]">
            <span>Needs Attention</span>
            {kpis.needsAttentionCount > 0 && (
              <span className="rounded-full bg-amber-600 px-2 py-0.5 text-[10px] font-bold text-white">
                Action
              </span>
            )}
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[#1b1b19]">
            {kpis.needsAttentionCount}
          </div>
          <div className="mt-1 text-[11px] text-[#6a6a64]">
            Missing print, receipt, label, or payment
          </div>
        </Link>

        <Link
          href="/orders?filter=in_production"
          className="rounded-md border border-[#dcd9ce] bg-white p-4 transition shadow-2xs hover:border-[#b9b5a6]"
        >
          <div className="text-[11px] font-bold uppercase tracking-wide text-[#6a6a64]">
            In Production
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[#1b1b19]">
            {kpis.inProduction}
          </div>
          <div className="mt-1 text-[11px] text-[#6a6a64]">
            Print &amp; KayraPrints bundles ready
          </div>
        </Link>

        <Link
          href="/orders?filter=ready"
          className="rounded-md border border-[#dcd9ce] bg-white p-4 transition shadow-2xs hover:border-[#b9b5a6]"
        >
          <div className="text-[11px] font-bold uppercase tracking-wide text-[#6a6a64]">
            Ready to Ship
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[#1b1b19]">
            {kpis.readyToShip}
          </div>
          <div className="mt-1 text-[11px] text-[#6a6a64]">
            4&quot;&times;6&quot; UPS label generated
          </div>
        </Link>

        <Link
          href="/orders"
          className="rounded-md border border-[#dcd9ce] bg-white p-4 transition shadow-2xs hover:border-[#b9b5a6]"
        >
          <div className="text-[11px] font-bold uppercase tracking-wide text-[#6a6a64]">
            Total Revenue
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[#1b1b19]">
            ${kpis.totalRevenue.toFixed(2)}
          </div>
          <div className="mt-1 text-[11px] text-[#6a6a64]">
            {kpis.totalOrders} orders &middot; Avg ${kpis.avgOrder.toFixed(2)}
            {netProfitUsd !== null ? ` · Net $${netProfitUsd.toFixed(2)}` : ""}
            {variantCount > 0 ? ` · ${variantCount} SKUs` : ""}
          </div>
        </Link>
      </section>

      {/* 3. Priority Action Queue + Fulfillment Specs Card */}
      <section className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_280px] gap-6 items-start">
        <div className="rounded-md border border-[#dcd9ce] bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ebe9e1] bg-[#faf9f6] px-5 py-3.5">
            <div>
              <h2 className="text-sm font-bold text-[#1b1b19]">
                Today&apos;s Action Queue
              </h2>
              <p className="text-[11px] text-[#6a6a64]">
                Oldest unfulfilled orders missing files, receipts, or UPS labels
              </p>
            </div>
            <Link
              href="/orders?filter=action_required"
              className="text-xs font-bold text-[#232a1c] underline underline-offset-2 hover:text-[#4a4943]"
            >
              Open Orders Center &rarr;
            </Link>
          </div>

          {kpis.actionQueue.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <div className="mx-auto inline-flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800">
                ✓
              </div>
              <p className="mt-2 text-xs font-semibold text-[#1b1b19]">
                All caught up — every active order has print files, receipts,
                and labels ready.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#ebe9e1]">
              {kpis.actionQueue.slice(0, 5).map((ord) => (
                <div
                  key={ord.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-[#faf9f6] transition"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-extrabold text-[#1b1b19]">
                        #{ord.order_number}
                      </span>
                      <span className="text-xs font-medium text-[#4a4943]">
                        {ord.buyer_name}
                      </span>
                      <span className="rounded bg-[#ebe9e1] px-1.5 py-0.5 text-[10px] font-bold text-[#232a1c]">
                        {PRODUCT_BADGE_MAP[ord.product_type]}
                      </span>
                      {ord.payment_status === "PENDING" && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                          Payment Pending
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-[#6a6a64]">
                      {ord.item_title} &middot;{" "}
                      <strong className="text-[#1b1b19]">
                        {ord.is_sample === 1
                          ? 'Sample 20"x15"'
                          : `${ord.prod_w_in}" x ${ord.prod_h_in}"`}
                      </strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 text-[10px] font-bold">
                      <span
                        className={`rounded px-1.5 py-0.5 ${
                          ord.print_file
                            ? "bg-emerald-100 text-emerald-900"
                            : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        Print {ord.print_file ? "✓" : "•"}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 ${
                          ord.receipt_file
                            ? "bg-emerald-100 text-emerald-900"
                            : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        Receipt {ord.receipt_file ? "✓" : "•"}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 ${
                          ord.label_file
                            ? "bg-emerald-100 text-emerald-900"
                            : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        Label {ord.label_file ? "✓" : "•"}
                      </span>
                    </div>

                    <Link
                      href={`/orders?highlight=${encodeURIComponent(ord.id)}`}
                      className="rounded bg-[#232a1c] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#2f3826] transition"
                    >
                      Resolve &rarr;
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Compact Fulfillment Specs Summary */}
        <aside className="rounded-md border border-[#dcd9ce] bg-white overflow-hidden">
          <div className="bg-[#1f261b] px-5 py-4 text-white">
            <div className="text-[10px] font-bold uppercase tracking-widest text-lime-200">
              Fulfillment Specs
            </div>
            <div className="mt-1 text-base font-extrabold">
              Houston, TX 77096
            </div>
          </div>

          <div className="p-4 space-y-3 text-xs text-[#4a4943]">
            <ul className="space-y-1.5 text-[11px] text-[#1b1b19]">
              <li>
                &#8226; <strong>Wallpaper:</strong> 23&quot; net panels (24&quot;
                w/ 1&quot; overlap), 150 PPI TIFF
              </li>
              <li>
                &#8226; <strong>Wood Decor:</strong> 6mm MDF + #00FF00
                CutContour PDF
              </li>
              <li>
                &#8226; <strong>Stickers:</strong> 300 PPI PNG + CutContour PDF
              </li>
              <li>
                &#8226; <strong>Posters:</strong> 300 PPI Archival TIFF
              </li>
            </ul>

            <div className="space-y-1 border-t border-[#ebe9e1] pt-2.5 text-[11px]">
              <div className="flex items-center justify-between">
                <span>Stripe Checkout</span>
                <strong
                  className={
                    stripeLive ? "text-emerald-700" : "text-[#4a4943]"
                  }
                >
                  {stripeLive ? "Live" : "Local Sandbox"}
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span>GoShippo UPS</span>
                <strong
                  className={
                    shippoLive ? "text-emerald-700" : "text-[#4a4943]"
                  }
                >
                  {shippoLive ? "Live API" : "Local 4x6 PDF"}
                </strong>
              </div>
            </div>

            <Link
              href="/settings"
              className="block w-full rounded border border-[#dcd9ce] bg-[#f5f5f2] py-1.5 text-center text-[11px] font-bold text-[#1b1b19] hover:bg-[#ebe9e1] transition"
            >
              Configure Pricing &amp; Keys
            </Link>
          </div>
        </aside>
      </section>

      {/* 4. Quick-Start Product Carousel */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#1b1b19]">
              Quick-Start Product Studio
            </h2>
            <p className="text-xs text-[#6a6a64]">
              Pick a catalog item to configure custom dimensions, preview panel
              cuts, or upload customer print files.
            </p>
          </div>
          <Link
            href="/catalog"
            className="text-xs font-semibold text-[#1b1b19] underline underline-offset-2 hover:text-[#4a4943]"
          >
            Browse full catalog &rarr;
          </Link>
        </div>

        {/* Category Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {CATEGORY_PILLS.map((cat) => {
            const active = activeCategory === cat.id;
            return (
              <button
                type="button"
                key={cat.id}
                onClick={() => {
                  setActiveCategory(cat.id);
                  setCarouselIndex(0);
                }}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-[#4e5245] text-white shadow-2xs"
                    : "border border-[#e2e0d8] bg-white text-[#4a4943] hover:bg-[#ebe9e1]"
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Wallpaper Material Sub-Pills */}
        {activeCategory === "WALLPAPER" && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span className="text-[11px] font-semibold text-[#6a6a64]">
              Wallpaper Materials:
            </span>
            {WALLPAPER_MATERIALS.map((mat) => {
              const active = activeWallpaperMat.code === mat.code;
              const mult =
                pricingConfig.materialMultipliers[mat.code] ?? mat.multiplier;
              const rate = (
                pricingConfig.baseSqFtRateUsd *
                mult *
                (1 - pricingConfig.discountPercent / 100)
              ).toFixed(2);
              return (
                <button
                  type="button"
                  key={mat.code}
                  onClick={() => setSelectedMaterial(mat.code)}
                  className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                    active
                      ? "border-[#232a1c] bg-[#232a1c] text-white"
                      : "border-[#dcd9ce] bg-white text-[#4a4943] hover:bg-[#ebe9e1]"
                  }`}
                >
                  {mat.name} &middot; ${rate}/sq.ft
                </button>
              );
            })}
          </div>
        )}

        {/* 4-Column Product Grid */}
        <div className="relative">
          {categoryProducts.length > 4 && (
            <>
              <button
                type="button"
                onClick={() =>
                  setCarouselIndex(
                    (i) =>
                      (i - 1 + categoryProducts.length) %
                      categoryProducts.length
                  )
                }
                aria-label="Previous products"
                className="absolute -left-3 top-[72px] lg:top-[100px] z-10 flex h-8 w-8 items-center justify-center rounded-sm border border-[#dcd9ce] bg-white text-xs font-bold text-[#4a4943] shadow-sm hover:bg-[#f5f5f2]"
              >
                &lsaquo;
              </button>
              <button
                type="button"
                onClick={() =>
                  setCarouselIndex((i) => (i + 1) % categoryProducts.length)
                }
                aria-label="Next products"
                className="absolute -right-3 top-[72px] lg:top-[100px] z-10 flex h-8 w-8 items-center justify-center rounded-sm border border-[#dcd9ce] bg-white text-xs font-bold text-[#4a4943] shadow-sm hover:bg-[#f5f5f2]"
              >
                &rsaquo;
              </button>
            </>
          )}

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 lg:gap-5">
            {visibleCards.map((prod) => {
              const isWood = prod.product_type === "WOOD_SIGN";
              const isSticker = prod.product_type === "STICKER";
              const isPoster = prod.product_type === "POSTER";

              return (
                <div
                  key={prod.id}
                  onClick={() => openDesigner(prod)}
                  className="group cursor-pointer rounded-md border border-[#e4e2da] bg-white p-2.5 transition hover:border-[#232a1c] shadow-2xs"
                >
                  <div
                    className={`relative aspect-square w-full overflow-hidden rounded-sm ${
                      isWood || isSticker ? "bg-[#faf9f6] p-4" : "bg-[#e4e2da]"
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={prod.preview_url}
                      alt={prod.title}
                      className={`h-full w-full transition duration-300 group-hover:scale-105 ${
                        isWood || isSticker ? "object-contain" : "object-cover"
                      }`}
                    />
                    <span className="absolute left-2 top-2 rounded bg-[#1f261b]/85 px-1.5 py-0.5 text-[10px] font-bold text-white">
                      {PRODUCT_BADGE_MAP[prod.product_type]}
                    </span>
                  </div>

                  <div className="pt-2.5 space-y-1">
                    <h3 className="text-xs font-bold text-[#1b1b19] line-clamp-1">
                      {prod.title}
                    </h3>
                    <div className="text-xs font-bold text-[#1b1b19]">
                      From USD{" "}
                      {isWood
                        ? minWoodSale
                        : isSticker
                          ? "18.00"
                          : isPoster
                            ? "24.00"
                            : pricingConfig.samplePriceUsd.toFixed(2)}
                    </div>
                    <div className="text-[11px] text-[#6a6a64] truncate">
                      {isWood
                        ? "6mm MDF + CutContour PDF"
                        : isSticker
                          ? "3M Vinyl + CutContour PDF"
                          : isPoster
                            ? "300 PPI Fine Art TIFF"
                            : `$${activeSqFtSale}/sq.ft (${activeWallpaperMat.name})`}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <ProductStudioModal
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        products={products}
        initialProduct={studioProduct}
        initialMaterial={selectedMaterial}
        pricingConfig={pricingConfig}
      />
    </div>
  );
}

export default function StorefrontPage() {
  return (
    <Suspense
      fallback={
        <div className="py-16 text-center text-sm text-[#6a6a64]">
          Loading PodFinch Dashboard...
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
