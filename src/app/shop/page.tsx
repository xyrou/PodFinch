"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ProductRecord } from "@/lib/db";
import {
  calculateStickerOrPosterOrder,
  calculateWallpaperOrder,
  calculateWoodSignOrder,
  DEFAULT_PRICING_CONFIG,
  type PricingFormulaConfig,
} from "@/lib/pricing";
import {
  ProductStudioModal,
  type StorefrontCartItem,
} from "@/components/ProductStudioModal";

type ShopCategoryFilter =
  | "ALL"
  | "WALLPAPER"
  | "WOOD_SIGN"
  | "STICKER"
  | "POSTER";

const CATEGORY_TABS: Array<{ id: ShopCategoryFilter; label: string }> = [
  { id: "ALL", label: "All Products" },
  { id: "WALLPAPER", label: "Custom Wallpaper" },
  { id: "WOOD_SIGN", label: "6mm Wood Wall Decor" },
  { id: "STICKER", label: "Die-Cut Stickers" },
  { id: "POSTER", label: "Fine Art Posters" },
];

function computeProductEstimate(
  product: ProductRecord,
  config: PricingFormulaConfig
): { listPriceUsd: number; salePriceUsd: number } {
  if (
    product.product_type === "SEAMLESS_ROLL" ||
    product.product_type === "WALL_MURAL"
  ) {
    const res = calculateWallpaperOrder({
      productType: product.product_type,
      enteredWidthIn: product.default_w_in,
      enteredHeightIn: product.default_h_in,
      material: "traditional_nonwoven",
      config,
    });
    return { listPriceUsd: res.listPriceUsd, salePriceUsd: res.salePriceUsd };
  }
  if (product.product_type === "WOOD_SIGN") {
    const res = calculateWoodSignOrder({
      widthIn: product.default_w_in,
      aspectRatio: product.aspect_ratio || 1.6,
      config,
    });
    return { listPriceUsd: res.listPriceUsd, salePriceUsd: res.salePriceUsd };
  }
  const res = calculateStickerOrPosterOrder({
    productType: product.product_type,
    widthIn: product.default_w_in,
    heightIn: product.default_h_in,
    config,
  });
  return { listPriceUsd: res.listPriceUsd, salePriceUsd: res.salePriceUsd };
}

function StorefrontContent() {
  const searchParams = useSearchParams();
  const initialCatParam = (searchParams.get("category") || "ALL").toUpperCase();
  const initialCategory: ShopCategoryFilter =
    initialCatParam === "WALLPAPER" ||
    initialCatParam === "WOOD_SIGN" ||
    initialCatParam === "STICKER" ||
    initialCatParam === "POSTER"
      ? initialCatParam
      : "ALL";

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [pricingConfig, setPricingConfig] = useState<PricingFormulaConfig>(
    DEFAULT_PRICING_CONFIG
  );
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<ShopCategoryFilter>(initialCategory);
  const [search, setSearch] = useState("");
  const [selectedProduct, setSelectedProduct] = useState<ProductRecord | null>(
    null
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmedOrderId, setConfirmedOrderId] = useState<string | null>(null);

  const [cart, setCart] = useState<StorefrontCartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [submittingCart, setSubmittingCart] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);
  const [buyerName, setBuyerName] = useState("");
  const [buyerEmail, setBuyerEmail] = useState("");
  const [street1, setStreet1] = useState("");
  const [city, setCity] = useState("");
  const [stateCode, setStateCode] = useState("");
  const [zip, setZip] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/catalog")
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        if (Array.isArray(data.products)) setProducts(data.products);
        if (data.pricingConfig) setPricingConfig(data.pricingConfig);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (category === "WALLPAPER") {
        if (
          p.product_type !== "SEAMLESS_ROLL" &&
          p.product_type !== "WALL_MURAL"
        ) {
          return false;
        }
      } else if (category !== "ALL" && p.product_type !== category) {
        return false;
      }
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.subtitle.toLowerCase().includes(q) ||
        p.tags.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q)
      );
    });
  }, [products, category, search]);

  const cartCount = useMemo(
    () => cart.reduce((acc, item) => acc + item.quantity, 0),
    [cart]
  );
  const cartSubtotal = useMemo(
    () =>
      cart.reduce((acc, item) => acc + item.unitPriceUsd * item.quantity, 0),
    [cart]
  );

  const openCustomizer = (product: ProductRecord) => {
    setSelectedProduct(product);
    setModalOpen(true);
  };

  const handleCartCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    setSubmittingCart(true);
    setCartError(null);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: cart.map((c) => ({
            productId: c.productId,
            material: c.material,
            isSample: c.isSample,
            enteredWidthIn: c.enteredWidthIn,
            enteredHeightIn: c.enteredHeightIn,
            cropX: c.cropX,
            cropY: c.cropY,
            personalizationText: c.personalizationText,
            quantity: c.quantity,
          })),
          buyerName,
          buyerEmail,
          street1,
          city,
          state: stateCode,
          zip,
          country: "US",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Checkout failed.");
      }
      if (data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
        return;
      }
      setCart([]);
      setCartOpen(false);
      setConfirmedOrderId(data.orderId);
    } catch (err) {
      setCartError((err as Error).message);
    } finally {
      setSubmittingCart(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f5f2] text-[#1b1b19]">
      {/* Storefront Header */}
      <header className="border-b border-[#dcd9ce] bg-white">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#232a1c] text-xs font-extrabold tracking-tight text-lime-300">
              PF
            </div>
            <div>
              <div className="text-base font-extrabold tracking-tight text-[#1b1b19]">
                PodFinch Studio Storefront
              </div>
              <div className="text-[11px] text-[#6a6a64]">
                Printed &amp; Cut in Houston, TX &middot; HP Latex GREENGUARD
                Gold Inks
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-[#dcd9ce] bg-[#f5f5f2] px-3 py-1 text-[11px] font-semibold text-[#4a4943]">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              23&quot; Multi-Panel &amp; CutContour Live Calculator
            </span>
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="rounded bg-[#232a1c] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#2f3826] transition"
            >
              Cart ({cartCount}){cartCount > 0 ? ` · $${cartSubtotal.toFixed(2)}` : ""}
            </button>
            <Link
              href="/"
              className="rounded border border-[#dcd9ce] px-3 py-1.5 text-xs font-bold text-[#4a4943] hover:bg-[#ebe9e1] transition"
            >
              Admin Portal &rarr;
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1240px] space-y-6 px-4 py-8 sm:px-6">
        {/* Inline Order Confirmation Banner (Local Sandbox Checkout) */}
        {confirmedOrderId && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-emerald-300 bg-emerald-50 px-5 py-4">
            <div>
              <div className="text-sm font-bold text-emerald-950">
                Order Confirmed: {confirmedOrderId}
              </div>
              <p className="mt-0.5 text-xs text-emerald-900">
                Thank you! Your custom specifications and print-ready production
                files have been queued in our Houston facility.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setConfirmedOrderId(null)}
              className="rounded border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Storefront Hero Banner */}
        <section className="rounded-md border border-[#dcd9ce] bg-[#1f261b] p-6 text-white sm:p-8">
          <div className="max-w-2xl space-y-2">
            <div className="inline-block rounded bg-[#84e12e] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#1b1b19]">
              Made to Measure &middot; Ships Worldwide
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              Custom Wall Murals, 6mm Wood Signs &amp; Precision Die-Cut Prints
            </h1>
            <p className="text-xs leading-relaxed text-stone-300 sm:text-sm">
              Enter your exact wall width and height, preview 23&quot;
              numbered panels with live crop positioning, or combine multiple
              custom designs into a single checkout cart.
            </p>
          </div>
        </section>

        {/* Category Filter Tabs + Search */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#dcd9ce] bg-white p-3">
          <div className="flex flex-wrap gap-1.5">
            {CATEGORY_TABS.map((tab) => {
              const active = category === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategory(tab.id)}
                  className={`rounded px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? "bg-[#232a1c] text-white"
                      : "bg-[#f5f5f2] text-[#4a4943] hover:bg-[#ebe9e1]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search designs, motifs, or tags..."
            className="w-full rounded border border-[#dcd9ce] px-3 py-1.5 text-xs sm:w-64"
          />
        </section>

        {/* Product Grid */}
        {loading ? (
          <div className="rounded-md border border-[#dcd9ce] bg-white p-12 text-center text-xs text-[#6a6a64]">
            Loading storefront catalog...
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="rounded-md border border-[#dcd9ce] bg-white p-12 text-center text-xs text-[#6a6a64]">
            No products matched your filter. Try clearing your search query.
          </div>
        ) : (
          <section className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredProducts.map((product) => {
              const estimate = computeProductEstimate(product, pricingConfig);

              return (
                <article
                  key={product.id}
                  className="flex flex-col overflow-hidden rounded-md border border-[#dcd9ce] bg-white transition hover:border-[#b9b5a6] hover:shadow-xs"
                >
                  <div className="relative aspect-4/3 w-full overflow-hidden bg-[#ebe9e1]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={product.preview_url}
                      alt={product.title}
                      className="h-full w-full object-cover transition duration-300 hover:scale-[1.02]"
                    />
                    <span className="absolute left-2.5 top-2.5 rounded bg-[#1f261b]/85 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-lime-200">
                      {product.product_type.replace("_", " ")}
                    </span>
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <h2 className="text-sm font-bold text-[#1b1b19] line-clamp-2">
                        {product.title}
                      </h2>
                      <p className="mt-1.5 text-xs text-[#6a6a64] line-clamp-2">
                        {product.subtitle}
                      </p>
                      <div className="mt-2.5 text-[11px] font-medium text-[#4a4943]">
                        Default Size: {product.default_w_in}&quot; W &times;{" "}
                        {product.default_h_in}&quot; H
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-[#ebe9e1] pt-3">
                      <div>
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-base font-extrabold text-[#1b1b19]">
                            ${estimate.salePriceUsd.toFixed(2)}
                          </span>
                          <span className="text-[11px] text-[#6a6a64] line-through">
                            ${estimate.listPriceUsd.toFixed(2)}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#6a6a64]">
                          {pricingConfig.discountPercent}% Launch Savings
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => openCustomizer(product)}
                        className="rounded bg-[#84e12e] px-3.5 py-2 text-xs font-bold text-[#1b1b19] hover:bg-[#74cc24] transition"
                      >
                        Customize &amp; Order
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </main>

      <footer className="mt-12 border-t border-[#dcd9ce] bg-white py-5 text-center text-[11px] text-[#6a6a64]">
        PodFinch Custom Print &amp; Wall Decor Studio &middot; Houston, TX
        77096 &middot;{" "}
        <Link href="/" className="font-semibold text-[#1b1b19] underline">
          Admin Portal
        </Link>
      </footer>

      <ProductStudioModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        products={products}
        initialProduct={selectedProduct}
        pricingConfig={pricingConfig}
        customerMode={true}
        onAddToCart={(item) => {
          setCart((prev) => [...prev, item]);
          setCartOpen(true);
        }}
        onOrderCreated={(orderId) => {
          setConfirmedOrderId(orderId);
        }}
      />

      {/* Multi-Item Storefront Cart Drawer */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50"
          onClick={() => setCartOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#dcd9ce] px-5 py-4">
              <div>
                <h2 className="text-base font-extrabold text-[#1b1b19]">
                  Your Custom Cart ({cartCount})
                </h2>
                <p className="text-[11px] text-[#6a6a64]">
                  Single Stripe / Sandbox checkout for multi-item orders
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="rounded border border-[#dcd9ce] px-2.5 py-1 text-xs font-bold"
              >
                &times;
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {cart.length === 0 ? (
                <div className="rounded border border-dashed border-[#dcd9ce] bg-[#f5f5f2] p-8 text-center text-[#6a6a64]">
                  Your cart is empty. Click &quot;Customize &amp; Order&quot; on
                  any design and choose &quot;+ Add to Cart&quot;.
                </div>
              ) : (
                <>
                  <div className="space-y-2.5">
                    {cart.map((item) => (
                      <div
                        key={item.id}
                        className="flex gap-3 rounded border border-[#dcd9ce] bg-[#faf9f6] p-3"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.previewUrl}
                          alt={item.productTitle}
                          className="h-14 w-14 shrink-0 rounded border border-[#dcd9ce] object-cover bg-white"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="font-bold text-[#1b1b19] truncate">
                            {item.productTitle}
                          </div>
                          <div className="text-[11px] text-[#6a6a64]">
                            {item.summaryLabel}
                          </div>
                          <div className="flex items-center justify-between pt-1">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setCart((prev) =>
                                    prev.map((x) =>
                                      x.id === item.id
                                        ? {
                                            ...x,
                                            quantity: Math.max(1, x.quantity - 1),
                                          }
                                        : x
                                    )
                                  )
                                }
                                className="h-5 w-5 rounded border border-[#dcd9ce] bg-white font-bold"
                              >
                                -
                              </button>
                              <span className="font-bold">{item.quantity}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setCart((prev) =>
                                    prev.map((x) =>
                                      x.id === item.id
                                        ? { ...x, quantity: x.quantity + 1 }
                                        : x
                                    )
                                  )
                                }
                                className="h-5 w-5 rounded border border-[#dcd9ce] bg-white font-bold"
                              >
                                +
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setCart((prev) =>
                                    prev.filter((x) => x.id !== item.id)
                                  )
                                }
                                className="ml-2 text-[10px] font-bold text-red-700 hover:underline"
                              >
                                Remove
                              </button>
                            </div>
                            <span className="font-extrabold text-[#1b1b19]">
                              ${(item.unitPriceUsd * item.quantity).toFixed(2)}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <form
                    onSubmit={handleCartCheckout}
                    className="space-y-2.5 border-t border-[#ebe9e1] pt-4"
                  >
                    <div className="font-bold text-[#1b1b19]">
                      Shipping Details (Subtotal: ${cartSubtotal.toFixed(2)} USD)
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        value={buyerName}
                        onChange={(e) => setBuyerName(e.target.value)}
                        placeholder="Full Name"
                        className="rounded border border-[#dcd9ce] px-2.5 py-2"
                      />
                      <input
                        type="email"
                        required
                        value={buyerEmail}
                        onChange={(e) => setBuyerEmail(e.target.value)}
                        placeholder="Email"
                        className="rounded border border-[#dcd9ce] px-2.5 py-2"
                      />
                    </div>
                    <input
                      type="text"
                      required
                      value={street1}
                      onChange={(e) => setStreet1(e.target.value)}
                      placeholder="Street Address"
                      className="w-full rounded border border-[#dcd9ce] px-2.5 py-2"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="City"
                        className="rounded border border-[#dcd9ce] px-2.5 py-2"
                      />
                      <input
                        type="text"
                        required
                        value={stateCode}
                        onChange={(e) => setStateCode(e.target.value)}
                        placeholder="State"
                        className="rounded border border-[#dcd9ce] px-2.5 py-2"
                      />
                      <input
                        type="text"
                        required
                        value={zip}
                        onChange={(e) => setZip(e.target.value)}
                        placeholder="ZIP"
                        className="rounded border border-[#dcd9ce] px-2.5 py-2"
                      />
                    </div>
                    {cartError && (
                      <div className="rounded border border-red-200 bg-red-50 p-2 text-red-800">
                        {cartError}
                      </div>
                    )}
                    <button
                      type="submit"
                      disabled={submittingCart}
                      className="w-full rounded bg-[#84e12e] py-2.5 text-xs font-bold text-[#1b1b19] hover:bg-[#74cc24] disabled:opacity-50"
                    >
                      {submittingCart
                        ? "Placing Multi-Item Order..."
                        : `Complete Order ($${cartSubtotal.toFixed(2)} USD)`}
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ShopPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#f5f5f2] flex items-center justify-center text-xs text-[#6a6a64]">
          Loading storefront...
        </div>
      }
    >
      <StorefrontContent />
    </Suspense>
  );
}
