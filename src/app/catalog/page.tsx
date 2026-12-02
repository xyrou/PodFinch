"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  DEFAULT_PRICING_CONFIG,
  WALLPAPER_MATERIALS,
  type CatalogCategory,
  type MaterialCode,
  type PricingFormulaConfig,
  type ProductType,
} from "@/lib/pricing";
import type { ProductRecord } from "@/lib/db";
import { ProductStudioModal } from "@/components/ProductStudioModal";
import { ProductManageModal } from "@/components/ProductManageModal";
import { VariantsCatalogPanel } from "@/components/VariantsCatalogPanel";

type CatalogTab = "FOR_YOU" | "MY_PRODUCTS" | "VARIANTS" | CatalogCategory;

const TOP_TABS: { id: CatalogTab; label: string }[] = [
  { id: "FOR_YOU", label: "For you" },
  { id: "WALLPAPER", label: "Wallpaper" },
  { id: "WOOD_WALL_DECOR", label: "Wood wall decor" },
  { id: "STICKER", label: "Sticker" },
  { id: "POSTER", label: "Poster" },
  { id: "VARIANTS", label: "Variants & SKUs" },
  { id: "MY_PRODUCTS", label: "My products" },
];

const EXPLORE_CARDS: {
  title: string;
  subtitle: string;
  image: string;
  category: CatalogCategory;
  material?: MaterialCode;
}[] = [
  {
    title: "Traditional Textile",
    subtitle: "Wallpaper · Paste",
    image: "/catalog/mural-sage-heron.jpg",
    category: "WALLPAPER",
    material: "traditional_nonwoven",
  },
  {
    title: "3M Smooth Vinyl",
    subtitle: "Wallpaper · Air-Release",
    image: "/catalog/seamless-cream.jpg",
    category: "WALLPAPER",
    material: "3m_vinyl",
  },
  {
    title: "Peel & Stick Canvas",
    subtitle: "Wallpaper · Textured",
    image: "/catalog/mural-italian-baroque.jpg",
    category: "WALLPAPER",
    material: "textured_peel_stick",
  },
  {
    title: "Wood wall decor",
    subtitle: "6mm Laser-Cut",
    image: "/catalog/wood-cars-marley.jpg",
    category: "WOOD_WALL_DECOR",
  },
  {
    title: "Sticker",
    subtitle: "3M Die-Cut Vinyl",
    image: "/catalog/wood-brooklyn.jpg",
    category: "STICKER",
  },
  {
    title: "Poster",
    subtitle: "200 gsm Fine Art",
    image: "/catalog/mural-rustic-stone.jpg",
    category: "POSTER",
  },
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

function CatalogPageContent() {
  const searchParams = useSearchParams();
  const urlTab = searchParams.get("tab");

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [pricingConfig, setPricingConfig] = useState<PricingFormulaConfig>(
    DEFAULT_PRICING_CONFIG
  );
  const [activeTab, setActiveTab] = useState<CatalogTab>(
    urlTab === "my-products"
      ? "MY_PRODUCTS"
      : urlTab === "variants"
        ? "VARIANTS"
        : "FOR_YOU"
  );
  const [wallpaperMenuOpen, setWallpaperMenuOpen] = useState(false);
  const [selectedMaterial, setSelectedMaterial] = useState<MaterialCode>(
    "traditional_nonwoven"
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [favorites, setFavorites] = useState<Record<string, boolean>>({});
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioProduct, setStudioProduct] = useState<ProductRecord | null>(
    null
  );
  const [manageOpen, setManageOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductRecord | null>(
    null
  );

  useEffect(() => {
    if (urlTab === "my-products") {
      setActiveTab("MY_PRODUCTS");
    }
  }, [urlTab]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("podfinch_favorites");
      if (saved) {
        setFavorites(JSON.parse(saved) as Record<string, boolean>);
      }
    } catch {
      // ignore invalid localStorage data
    }
  }, []);

  useEffect(() => {
    fetch("/api/catalog")
      .then((r) => r.json())
      .then((data) => {
        setProducts(data.products ?? []);
        if (data.pricingConfig) setPricingConfig(data.pricingConfig);
      });
  }, []);

  const toggleFavorite = (productId: string) => {
    setFavorites((prev) => {
      const next = { ...prev, [productId]: !prev[productId] };
      try {
        localStorage.setItem("podfinch_favorites", JSON.stringify(next));
      } catch {
        // ignore storage quota issues
      }
      return next;
    });
  };

  const activeWallpaperMat = useMemo(
    () =>
      WALLPAPER_MATERIALS.find((m) => m.code === selectedMaterial) ??
      WALLPAPER_MATERIALS[0],
    [selectedMaterial]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const catMatch =
        activeTab === "FOR_YOU"
          ? true
          : activeTab === "MY_PRODUCTS"
            ? Boolean(favorites[p.id])
            : getCategoryForProductType(p.product_type) === activeTab;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.subtitle.toLowerCase().includes(q) ||
        p.tags.toLowerCase().includes(q) ||
        p.product_type.toLowerCase().includes(q)
      );
    });
  }, [products, activeTab, searchQuery, favorites]);

  const favoriteCount = useMemo(
    () => products.filter((p) => Boolean(favorites[p.id])).length,
    [products, favorites]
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

  const handleExploreClick = (card: (typeof EXPLORE_CARDS)[number]) => {
    setActiveTab(card.category);
    if (card.material) {
      setSelectedMaterial(card.material);
    }
    if (typeof document !== "undefined") {
      document
        .getElementById("catalog-products")
        ?.scrollIntoView({ behavior: "smooth" });
    }
  };

  const openProductDesigner = (prod: ProductRecord) => {
    setStudioProduct(prod);
    setStudioOpen(true);
  };

  return (
    <div className="space-y-8">
      {/* 1. Top Horizontal Category Sub-Navbar + USA | USD matching Screenshot 2 */}
      <div
        className="space-y-3"
        onMouseLeave={() => setWallpaperMenuOpen(false)}
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e5e3db] pb-3">
          <div className="flex flex-wrap items-center gap-2">
            {TOP_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  type="button"
                  key={tab.id}
                  onMouseEnter={() => {
                    if (tab.id === "WALLPAPER") setWallpaperMenuOpen(true);
                  }}
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (tab.id === "WALLPAPER") setWallpaperMenuOpen(true);
                  }}
                  className={`rounded-md px-3.5 py-1.5 text-xs transition ${
                    active
                      ? "border border-[#dcd9ce] bg-white font-bold text-[#1b1b19] shadow-2xs"
                      : "border border-transparent font-medium text-[#4a4943] hover:text-[#1b1b19]"
                  }`}
                >
                  {tab.id === "MY_PRODUCTS" && favoriteCount > 0
                    ? `${tab.label} (${favoriteCount})`
                    : tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1b1b19]">
              <span aria-hidden="true">🇺🇸</span>
              <span>USA | USD</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingProduct(null);
                setManageOpen(true);
              }}
              className="rounded-sm bg-[#84e12e] px-3.5 py-1.5 text-xs font-bold text-[#1b1b19] hover:bg-[#74cc24] transition"
            >
              + Add Product
            </button>
          </div>
        </div>

        {/* Wallpaper Sub-Bar: Traditional Textile · 3M Smooth Vinyl · Peel & Stick Canvas */}
        {(activeTab === "WALLPAPER" || wallpaperMenuOpen) && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-[#dcd9ce] bg-white px-4 py-2.5 shadow-2xs">
            <span className="mr-2 text-[11px] font-bold uppercase tracking-wide text-[#6a6a64]">
              Wallpaper Material Types:
            </span>
            {WALLPAPER_MATERIALS.map((mat) => {
              const active = activeWallpaperMat.code === mat.code;
              const mult =
                pricingConfig.materialMultipliers[mat.code] ?? mat.multiplier;
              const sqFt = (
                pricingConfig.baseSqFtRateUsd *
                mult *
                (1 - pricingConfig.discountPercent / 100)
              ).toFixed(2);
              return (
                <button
                  type="button"
                  key={mat.code}
                  onClick={() => {
                    setActiveTab("WALLPAPER");
                    setSelectedMaterial(mat.code);
                  }}
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? "border-[#232a1c] bg-[#232a1c] text-white"
                      : "border-[#dcd9ce] bg-[#f5f5f2] text-[#1b1b19] hover:bg-[#ebe9e1]"
                  }`}
                >
                  <span>{mat.name}</span>
                  <span
                    className={`text-[10px] ${
                      active ? "text-lime-200" : "text-[#6a6a64]"
                    }`}
                  >
                    ${sqFt}/sq.ft
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Full-Width Search Input matching Screenshot 2 */}
        <div className="relative">
          <svg
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6a6a64]"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="M21 21l-4.35-4.35" />
          </svg>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="What are you looking for?"
            className="w-full rounded-md border border-[#dcd9ce] bg-white py-2.5 pl-10 pr-4 text-xs text-[#1b1b19] placeholder:text-[#75746d] focus:border-[#232a1c] focus:outline-none"
          />
        </div>
      </div>

      {/* 2. "Explore PodFinch's best" 6-Column Vertical Category Cards */}
      <section className="space-y-3">
        <div>
          <h1 className="text-xl font-bold text-[#1b1b19]">
            Explore PodFinch&apos;s best
          </h1>
          <p className="mt-0.5 text-xs text-[#6a6a64]">
            Here are some of the most popular product categories in our catalog.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3.5">
          {EXPLORE_CARDS.map((card) => {
            const isActive =
              activeTab === card.category &&
              (!card.material || activeWallpaperMat.code === card.material);
            return (
              <button
                type="button"
                key={card.title}
                onClick={() => handleExploreClick(card)}
                className={`group flex flex-col overflow-hidden rounded-sm border bg-white text-center transition ${
                  isActive
                    ? "border-[#232a1c] ring-1 ring-[#232a1c]"
                    : "border-[#e4e2da] hover:border-[#a7a394]"
                }`}
              >
                <div className="aspect-[4/4.2] w-full overflow-hidden bg-[#f0efe9]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={card.image}
                    alt={card.title}
                    className={`h-full w-full transition duration-300 group-hover:scale-105 ${
                      card.category === "WOOD_WALL_DECOR" ||
                      card.category === "STICKER"
                        ? "object-contain bg-white p-2"
                        : "object-cover"
                    }`}
                  />
                </div>
                <div className="w-full bg-[#f5f5f2] px-2 py-3">
                  <div className="text-xs font-bold text-[#1b1b19] truncate">
                    {card.title}
                  </div>
                  <div className="text-[10px] text-[#6a6a64] truncate">
                    {card.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. Compact Production Highlight Strip */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-sm bg-[#440e0b] px-6 py-4 text-white">
        <div className="space-y-1">
          <div className="text-base font-extrabold tracking-tight">
            Custom Wallpaper, 6mm Wood Decor, Stickers &amp; Fine Art Posters
          </div>
          <p className="text-xs text-stone-200">
            Every catalog design supports custom sizing, 23&quot; net panel
            rounding, CutContour PDF output, and KayraPrints receipts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setActiveTab("FOR_YOU");
            document
              .getElementById("catalog-products")
              ?.scrollIntoView({ behavior: "smooth" });
          }}
          className="shrink-0 rounded bg-white px-4 py-2 text-xs font-bold text-[#1b1b19] hover:bg-stone-100 transition"
        >
          Browse Top Picks
        </button>
      </section>

      {/* 4. "Top picks" 4-Column Product Grid with Heart Icons */}
      <section id="catalog-products" className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-[#1b1b19]">
            {activeTab === "FOR_YOU"
              ? "Top picks"
              : activeTab === "MY_PRODUCTS"
                ? "My saved products"
                : activeTab === "WALLPAPER"
                  ? `Wallpaper · ${activeWallpaperMat.name}`
                  : TOP_TABS.find((t) => t.id === activeTab)?.label}
          </h2>
          <button
            type="button"
            onClick={() => {
              setActiveTab("FOR_YOU");
              setSearchQuery("");
            }}
            className="text-xs font-semibold text-[#1b1b19] underline underline-offset-2 hover:text-[#4a4943]"
          >
            See all
          </button>
        </div>

        {activeTab === "VARIANTS" ? (
          <VariantsCatalogPanel products={products} />
        ) : filteredProducts.length === 0 ? (
          <div className="rounded-md border border-[#dcd9ce] bg-white p-10 text-center text-xs text-[#6a6a64]">
            {activeTab === "MY_PRODUCTS" && !searchQuery.trim() ? (
              <>
                You haven&apos;t saved any favorite products yet. Click the
                heart icon on any catalog item to save it here.{" "}
                <button
                  type="button"
                  onClick={() => setActiveTab("FOR_YOU")}
                  className="font-bold text-[#232a1c] underline"
                >
                  Browse catalog
                </button>
              </>
            ) : (
              <>
                No products matched &ldquo;{searchQuery}&rdquo;.{" "}
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setActiveTab("FOR_YOU");
                  }}
                  className="font-bold text-[#232a1c] underline"
                >
                  Reset filters
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 lg:gap-5">
            {filteredProducts.map((prod) => {
              const isWood = prod.product_type === "WOOD_SIGN";
              const isSticker = prod.product_type === "STICKER";
              const isPoster = prod.product_type === "POSTER";
              const fav = Boolean(favorites[prod.id]);

              return (
                <div
                  key={prod.id}
                  onClick={() => openProductDesigner(prod)}
                  className="group cursor-pointer space-y-2.5"
                >
                  <div
                    className={`relative aspect-square w-full overflow-hidden rounded-sm border border-[#e4e2da] ${
                      isWood || isSticker ? "bg-white p-4" : "bg-[#e4e2da]"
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
                    <span className="absolute left-2.5 top-2.5 rounded bg-[#1f261b]/85 px-1.5 py-0.5 text-[10px] font-bold text-white">
                      {PRODUCT_BADGE_MAP[prod.product_type]}
                    </span>
                    <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingProduct(prod);
                          setManageOpen(true);
                        }}
                        aria-label="Edit product"
                        className="rounded border border-[#dcd9ce] bg-white px-2 py-1 text-[10px] font-bold text-[#1b1b19] shadow-2xs hover:bg-[#ebe9e1]"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(prod.id);
                        }}
                        aria-label="Save product"
                        className="flex h-7 w-7 items-center justify-center rounded border border-[#dcd9ce] bg-white text-xs text-[#4a4943] shadow-2xs hover:text-red-600"
                      >
                        {fav ? "♥" : "♡"}
                      </button>
                    </div>
                  </div>

                  <div>
                      <h3 className="text-xs font-bold text-[#1b1b19] line-clamp-1">
                        {prod.title}
                      </h3>
                      <p className="mt-0.5 text-[11px] text-[#6a6a64]">
                        By PodFinch
                        {prod.sku ? ` · ${prod.sku}` : ""}
                      </p>
                    <div className="mt-1.5 text-xs font-bold text-[#1b1b19]">
                      From USD{" "}
                      {isWood
                        ? minWoodSale
                        : isSticker
                          ? "18.00"
                          : isPoster
                            ? "24.00"
                            : pricingConfig.samplePriceUsd.toFixed(2)}
                    </div>
                    <div className="text-[11px] text-[#6a6a64]">
                      {isWood
                        ? "From USD 43.50 with PodFinch Premium"
                        : isSticker
                          ? "CutContour 3M Vinyl · 300 PPI"
                          : isPoster
                            ? "200 gsm Fine Art Print · 300 PPI"
                            : `From USD ${activeSqFtSale}/sq.ft (${activeWallpaperMat.name})`}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <ProductStudioModal
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        products={products}
        initialProduct={studioProduct}
        initialMaterial={selectedMaterial}
        pricingConfig={pricingConfig}
      />

      <ProductManageModal
        open={manageOpen}
        product={editingProduct}
        onClose={() => setManageOpen(false)}
        onSaved={(nextProducts) => setProducts(nextProducts)}
      />
    </div>
  );
}

export default function CatalogPage() {
  return (
    <Suspense
      fallback={
        <div className="py-16 text-center text-sm text-[#6a6a64]">
          Loading PodFinch Catalog...
        </div>
      }
    >
      <CatalogPageContent />
    </Suspense>
  );
}
