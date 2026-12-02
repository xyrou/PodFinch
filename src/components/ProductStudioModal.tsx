"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  calculateStickerOrPosterOrder,
  calculateWallpaperOrder,
  calculateWoodSignOrder,
  HP_LATEX_CERTIFICATION_TEXT,
  WALLPAPER_MATERIALS,
  type MaterialCode,
  type PricingFormulaConfig,
} from "@/lib/pricing";
import type { ProductRecord } from "@/lib/db";
import { useToast } from "@/components/ToastProvider";

export interface StorefrontCartItem {
  id: string;
  productId: string;
  productTitle: string;
  productType: string;
  previewUrl: string;
  material: MaterialCode;
  isSample: boolean;
  enteredWidthIn: number;
  enteredHeightIn: number;
  cropX: number;
  cropY: number;
  personalizationText: string;
  quantity: number;
  unitPriceUsd: number;
  summaryLabel: string;
}

export interface ProductStudioModalProps {
  open: boolean;
  onClose: () => void;
  products: ProductRecord[];
  initialProduct?: ProductRecord | null;
  initialMaterial?: MaterialCode;
  initialQuantity?: number;
  pricingConfig: PricingFormulaConfig;
  onOrderCreated?: (orderId: string) => void;
  onAddToCart?: (item: StorefrontCartItem) => void;
  customerMode?: boolean;
}

export function ProductStudioModal({
  open,
  onClose,
  products,
  initialProduct,
  initialMaterial = "traditional_nonwoven",
  initialQuantity = 1,
  pricingConfig,
  onOrderCreated,
  onAddToCart,
  customerMode = false,
}: ProductStudioModalProps) {
  const router = useRouter();
  const toast = useToast();

  const [step, setStep] = useState<1 | 2>(1);
  const [selectedId, setSelectedId] = useState<string>("");
  const [unitMode, setUnitMode] = useState<"in" | "cm">("in");
  const [enteredWidthIn, setEnteredWidthIn] = useState<number>(90);
  const [enteredHeightIn, setEnteredHeightIn] = useState<number>(64);
  const [material, setMaterial] = useState<MaterialCode>(initialMaterial);
  const [isSample, setIsSample] = useState<boolean>(false);
  const [quantity, setQuantity] = useState<number>(Math.max(1, initialQuantity));
  const [cropX, setCropX] = useState<number>(0.5);
  const [cropY, setCropY] = useState<number>(0.5);
  const [personalizationText, setPersonalizationText] =
    useState<string>("MARLEY");
  const [showPanelGuides, setShowPanelGuides] = useState<boolean>(true);
  const [showSofaScale, setShowSofaScale] = useState<boolean>(false);

  // Interactive drag-to-pan state
  const previewBoxRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originCropX: number;
    originCropY: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    originCropX: 0.5,
    originCropY: 0.5,
  });

  // Upload state
  const [productionMode, setProductionMode] = useState<"PRODUCE" | "UPLOAD">(
    "PRODUCE"
  );
  const [dragUploadActive, setDragUploadActive] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState<string | null>(
    null
  );
  const [uploadInspection, setUploadInspection] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [uploading, setUploading] = useState(false);

  // Step 2: Shipping details
  const [buyerName, setBuyerName] = useState("Rosemary Sparks");
  const [buyerEmail, setBuyerEmail] = useState("rosegrace47810@gmail.com");
  const [street1, setStreet1] = useState("110 Powe Dr.");
  const [city, setCity] = useState("WINCHESTER");
  const [stateCode, setStateCode] = useState("KY");
  const [zip, setZip] = useState("40391-2905");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    const prod = initialProduct ?? products[0];
    if (prod) {
      setSelectedId(prod.id);
      setEnteredWidthIn(prod.default_w_in);
      setEnteredHeightIn(prod.default_h_in);
    }
    if (WALLPAPER_MATERIALS.some((m) => m.code === initialMaterial)) {
      setMaterial(initialMaterial);
    }
    setIsSample(false);
    setQuantity(Math.max(1, initialQuantity));
    setShowSofaScale(false);
    setErrorMsg(null);
    setSubmitting(false);
    setProductionMode("PRODUCE");
    setUploadedFileName(null);
    setUploadedPreviewUrl(null);
    setUploadInspection(null);
  }, [open, initialProduct, initialMaterial, initialQuantity, products]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const selectedProduct = useMemo(
    () =>
      products.find((p) => p.id === selectedId) ?? initialProduct ?? products[0],
    [products, selectedId, initialProduct]
  );

  const activeWallpaperMaterial = useMemo(
    () =>
      WALLPAPER_MATERIALS.find((m) => m.code === material) ??
      WALLPAPER_MATERIALS[0],
    [material]
  );

  const wallCalc = useMemo(() => {
    if (
      !selectedProduct ||
      (selectedProduct.product_type !== "WALL_MURAL" &&
        selectedProduct.product_type !== "SEAMLESS_ROLL")
    ) {
      return null;
    }
    return calculateWallpaperOrder({
      productType: selectedProduct.product_type,
      enteredWidthIn,
      enteredHeightIn,
      material: activeWallpaperMaterial.code,
      isSample,
      config: pricingConfig,
    });
  }, [
    selectedProduct,
    enteredWidthIn,
    enteredHeightIn,
    activeWallpaperMaterial,
    isSample,
    pricingConfig,
  ]);

  const woodCalc = useMemo(() => {
    if (!selectedProduct || selectedProduct.product_type !== "WOOD_SIGN") {
      return null;
    }
    return calculateWoodSignOrder({
      widthIn: enteredWidthIn,
      aspectRatio: selectedProduct.aspect_ratio || 1.59,
      config: pricingConfig,
    });
  }, [selectedProduct, enteredWidthIn, pricingConfig]);

  const stickerPosterCalc = useMemo(() => {
    if (
      !selectedProduct ||
      (selectedProduct.product_type !== "STICKER" &&
        selectedProduct.product_type !== "POSTER")
    ) {
      return null;
    }
    return calculateStickerOrPosterOrder({
      productType: selectedProduct.product_type,
      widthIn: enteredWidthIn,
      heightIn: enteredHeightIn,
      config: pricingConfig,
    });
  }, [selectedProduct, enteredWidthIn, enteredHeightIn, pricingConfig]);

  if (!open || !selectedProduct) return null;

  const isWallpaper =
    selectedProduct.product_type === "WALL_MURAL" ||
    selectedProduct.product_type === "SEAMLESS_ROLL";
  const canDragCrop =
    selectedProduct.product_type === "WALL_MURAL" ||
    selectedProduct.product_type === "STICKER" ||
    selectedProduct.product_type === "POSTER";

  const activeSalePriceUsd = wallCalc
    ? wallCalc.salePriceUsd
    : woodCalc
      ? woodCalc.salePriceUsd
      : stickerPosterCalc?.salePriceUsd ?? 24;
  const activeListPriceUsd = wallCalc
    ? wallCalc.listPriceUsd
    : woodCalc
      ? woodCalc.listPriceUsd
      : stickerPosterCalc?.listPriceUsd ?? 32;

  const resolvedPpi =
    productionMode === "UPLOAD" && uploadInspection?.target_ppi
      ? Number(uploadInspection.target_ppi)
      : selectedProduct.product_type === "WOOD_SIGN" ||
          selectedProduct.product_type === "STICKER" ||
          selectedProduct.product_type === "POSTER" ||
          isSample
        ? 300
        : 150;

  const qualityBadge =
    resolvedPpi >= 150
      ? {
          label: `${resolvedPpi} PPI · Optimal Print Quality`,
          cls: "border-emerald-200 bg-emerald-50 text-emerald-900",
        }
      : resolvedPpi >= 100
        ? {
            label: `${resolvedPpi} PPI · Acceptable Wall Viewing`,
            cls: "border-amber-200 bg-amber-50 text-amber-900",
          }
        : {
            label: `${resolvedPpi} PPI · Low Resolution Warning`,
            cls: "border-red-200 bg-red-50 text-red-900",
          };

  const handleProductSwitch = (newId: string) => {
    const found = products.find((p) => p.id === newId);
    if (!found) return;
    setSelectedId(found.id);
    setEnteredWidthIn(found.default_w_in);
    setEnteredHeightIn(found.default_h_in);
    setIsSample(false);
    setErrorMsg(null);
  };

  const handleUploadInspect = async (file: File) => {
    setUploading(true);
    setErrorMsg(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("productType", selectedProduct.product_type);
      fd.append("widthIn", String(enteredWidthIn));
      fd.append("heightIn", String(enteredHeightIn));
      const r = await fetch("/api/upload-print", {
        method: "POST",
        body: fd,
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || "Upload failed.");
      setUploadedFileName(d.uploadedFileName);
      setUploadedPreviewUrl(d.previewUrl);
      setUploadInspection(d.inspection);
      toast.success(`Inspected ${file.name} (${d.inspection.target_ppi} PPI).`);
    } catch (err) {
      const msg = (err as Error).message;
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canDragCrop || isSample) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originCropX: cropX,
      originCropY: cropY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active || !previewBoxRef.current) return;
    const rect = previewBoxRef.current.getBoundingClientRect();
    const dx = (e.clientX - dragStateRef.current.startX) / Math.max(rect.width, 1);
    const dy = (e.clientY - dragStateRef.current.startY) / Math.max(rect.height, 1);
    setCropX(
      Math.max(0, Math.min(1, Number((dragStateRef.current.originCropX - dx).toFixed(2))))
    );
    setCropY(
      Math.max(0, Math.min(1, Number((dragStateRef.current.originCropY - dy).toFixed(2))))
    );
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);

    const resolvedMaterial: MaterialCode =
      selectedProduct.product_type === "WOOD_SIGN"
        ? "mdf_6mm"
        : selectedProduct.product_type === "STICKER"
          ? "vinyl_sticker"
          : selectedProduct.product_type === "POSTER"
            ? "archival_poster"
            : activeWallpaperMaterial.code;

    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: selectedProduct.id,
          material: resolvedMaterial,
          isSample: isWallpaper ? isSample : false,
          enteredWidthIn,
          enteredHeightIn:
            selectedProduct.product_type === "WOOD_SIGN"
              ? woodCalc?.heightIn ?? enteredHeightIn
              : enteredHeightIn,
          cropX,
          cropY,
          personalizationText:
            selectedProduct.product_type === "WOOD_SIGN"
              ? personalizationText
              : "",
          quantity,
          buyerName,
          buyerEmail,
          street1,
          city,
          state: stateCode,
          zip,
          country: "US",
          uploadedPrintFile:
            productionMode === "UPLOAD" ? uploadedFileName ?? undefined : undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to create order.");
      }

      toast.success(
        data.mode === "STRIPE_LIVE_SESSION"
          ? `Order ${data.orderId} created — redirecting to Stripe Checkout.`
          : `Order ${data.orderId} created with Print file & Receipt PDF.`
      );

      if (data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
        return;
      }
      if (onOrderCreated) {
        onOrderCreated(data.orderId);
        onClose();
        return;
      }
      if (data.redirectUrl) {
        onClose();
        router.push(data.redirectUrl);
      }
    } catch (err) {
      const msg = (err as Error).message;
      setErrorMsg(msg);
      toast.error(msg);
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="my-auto w-full max-w-5xl rounded-lg border border-[#dcd9ce] bg-white shadow-2xl overflow-hidden max-h-[94vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header with Stepper */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e3db] bg-[#faf9f6] px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-block rounded bg-[#232a1c] px-2 py-0.5 text-[10px] font-bold text-lime-200">
                {selectedProduct.product_type === "WALL_MURAL"
                  ? `WALLPAPER · MURAL (${activeWallpaperMaterial.name})`
                  : selectedProduct.product_type === "SEAMLESS_ROLL"
                    ? `WALLPAPER · SEAMLESS (${activeWallpaperMaterial.name})`
                    : selectedProduct.product_type === "WOOD_SIGN"
                      ? "WOOD WALL DECOR · 6MM"
                      : selectedProduct.product_type === "STICKER"
                        ? "STICKER · 3M DIE-CUT"
                        : "POSTER · 200 GSM FINE ART"}
              </span>
              {products.length > 1 && (
                <select
                  value={selectedProduct.id}
                  onChange={(e) => handleProductSwitch(e.target.value)}
                  className="max-w-xs rounded border border-[#dcd9ce] bg-white px-2.5 py-1 text-xs font-semibold text-[#1b1b19]"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <h2 className="mt-1 truncate text-base font-bold text-[#1b1b19]">
              {selectedProduct.title}
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Step Indicator */}
            <div className="hidden sm:flex items-center gap-1 rounded-full border border-[#dcd9ce] bg-white p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setStep(1)}
                className={`rounded-full px-2.5 py-1 transition ${
                  step === 1
                    ? "bg-[#232a1c] text-white"
                    : "text-[#6a6a64] hover:text-[#1b1b19]"
                }`}
              >
                1. Specs &amp; Material
              </button>
              <button
                type="button"
                onClick={() => setStep(2)}
                className={`rounded-full px-2.5 py-1 transition ${
                  step === 2
                    ? "bg-[#232a1c] text-white"
                    : "text-[#6a6a64] hover:text-[#1b1b19]"
                }`}
              >
                2. Shipping
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#dcd9ce] bg-white text-sm font-bold text-[#4a4943] hover:bg-[#ebe9e1]"
            >
              &#10005;
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="overflow-y-auto p-5 sm:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 6 Cols: Interactive Preview, Scale Ruler & Quality Badge */}
            <div className="space-y-3.5 lg:col-span-6">
              {/* Top Preview Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`rounded border px-2 py-0.5 text-[11px] font-bold ${qualityBadge.cls}`}
                >
                  {qualityBadge.label}
                </span>

                {isWallpaper && !isSample && (
                  <div className="flex items-center gap-2 text-[11px]">
                    <label className="flex cursor-pointer items-center gap-1 rounded border border-[#dcd9ce] bg-white px-2 py-0.5 font-medium text-[#1b1b19]">
                      <input
                        type="checkbox"
                        checked={showPanelGuides}
                        onChange={(e) => setShowPanelGuides(e.target.checked)}
                        className="accent-[#232a1c]"
                      />
                      23&quot; Cuts
                    </label>
                    <label className="flex cursor-pointer items-center gap-1 rounded border border-[#dcd9ce] bg-white px-2 py-0.5 font-medium text-[#1b1b19]">
                      <input
                        type="checkbox"
                        checked={showSofaScale}
                        onChange={(e) => setShowSofaScale(e.target.checked)}
                        className="accent-[#232a1c]"
                      />
                      Sofa Scale
                    </label>
                  </div>
                )}
              </div>

              <div className="flex flex-col items-center justify-center rounded-md border border-[#dcd9ce] bg-[#f5f5f2] p-4">
                {selectedProduct.product_type === "WOOD_SIGN" ? (
                  <div className="w-full max-w-md rounded bg-white p-4 border border-[#dcd9ce]">
                    <div className="flex items-center justify-center overflow-hidden rounded bg-[#faf9f6] p-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={
                          productionMode === "UPLOAD" && uploadedPreviewUrl
                            ? uploadedPreviewUrl
                            : selectedProduct.preview_url
                        }
                        alt={selectedProduct.title}
                        className="max-h-[280px] w-auto object-contain"
                      />
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-[#ebe9e1] pt-2 text-xs text-[#6a6a64]">
                      <span>
                        Text:{" "}
                        <strong className="text-[#1b1b19]">
                          {personalizationText || "MARLEY"}
                        </strong>
                      </span>
                      <span className="font-bold text-[#232a1c]">
                        {woodCalc?.widthIn}&quot;W &times; {woodCalc?.heightIn}
                        &quot;H (6 mm)
                      </span>
                    </div>
                  </div>
                ) : selectedProduct.product_type === "STICKER" ||
                  selectedProduct.product_type === "POSTER" ? (
                  <div className="w-full space-y-2.5">
                    <div
                      ref={previewBoxRef}
                      onPointerDown={handlePointerDown}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={handlePointerUp}
                      className="relative mx-auto w-full cursor-grab active:cursor-grabbing overflow-hidden rounded border border-[#dcd9ce] bg-white p-2 shadow-sm select-none"
                      style={{
                        aspectRatio: `${enteredWidthIn} / ${Math.max(1, enteredHeightIn)}`,
                        maxHeight: "300px",
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={
                          productionMode === "UPLOAD" && uploadedPreviewUrl
                            ? uploadedPreviewUrl
                            : selectedProduct.preview_url
                        }
                        alt={selectedProduct.title}
                        draggable={false}
                        className={`h-full w-full ${
                          selectedProduct.product_type === "STICKER"
                            ? "object-contain"
                            : "object-cover"
                        }`}
                        style={{
                          objectPosition: `${Math.round(cropX * 100)}% ${Math.round(cropY * 100)}%`,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-semibold text-[#4a4943]">
                      <span>
                        {selectedProduct.product_type === "STICKER"
                          ? `Vinyl Sticker · ${enteredWidthIn}"W × ${enteredHeightIn}"H @ 300 PPI`
                          : `Fine Art Poster · ${enteredWidthIn}"W × ${enteredHeightIn}"H @ 300 PPI`}
                      </span>
                      <span className="text-[#6a6a64]">
                        Drag preview to pan crop
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="w-full space-y-2.5">
                    <div
                      ref={previewBoxRef}
                      onPointerDown={handlePointerDown}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={handlePointerUp}
                      className={`relative mx-auto w-full overflow-hidden rounded border-2 border-[#232a1c] bg-[#e4e2da] shadow-sm transition-all select-none ${
                        canDragCrop && !isSample
                          ? "cursor-grab active:cursor-grabbing"
                          : ""
                      }`}
                      style={{
                        aspectRatio: wallCalc
                          ? `${wallCalc.productionWidthIn} / ${wallCalc.productionHeightIn}`
                          : "92 / 64",
                        maxHeight: "300px",
                      }}
                    >
                      {productionMode === "UPLOAD" && uploadedPreviewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={uploadedPreviewUrl}
                          alt="Uploaded preview"
                          draggable={false}
                          className="h-full w-full object-cover"
                          style={{
                            objectPosition: `${Math.round(cropX * 100)}% ${Math.round(cropY * 100)}%`,
                          }}
                        />
                      ) : selectedProduct.product_type === "SEAMLESS_ROLL" ? (
                        <div
                          className="h-full w-full"
                          style={{
                            backgroundImage: `url(${selectedProduct.preview_url})`,
                            backgroundRepeat: "repeat",
                            backgroundSize: isSample ? "45%" : "24%",
                          }}
                        />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={selectedProduct.preview_url}
                          alt={selectedProduct.title}
                          draggable={false}
                          className="h-full w-full object-cover"
                          style={{
                            objectPosition: `${Math.round(cropX * 100)}% ${Math.round(cropY * 100)}%`,
                          }}
                        />
                      )}

                      {showPanelGuides && wallCalc && !wallCalc.isSample && (
                        <div
                          className="pointer-events-none absolute inset-0 grid"
                          style={{
                            gridTemplateColumns: `repeat(${wallCalc.rollsRequired}, minmax(0, 1fr))`,
                          }}
                        >
                          {Array.from({ length: wallCalc.rollsRequired }).map(
                            (_, idx) => (
                              <div
                                key={idx}
                                className="relative flex flex-col justify-between border-r border-dashed border-white/85 p-1 last:border-r-0"
                              >
                                <span className="w-fit rounded bg-[#1f261b]/80 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  #{idx + 1} (23&quot;)
                                </span>
                              </div>
                            )
                          )}
                        </div>
                      )}

                      {wallCalc &&
                        !wallCalc.isSample &&
                        wallCalc.extraMarginWidthIn > 0 && (
                          <div
                            className="pointer-events-none absolute right-0 top-0 bottom-0 border-l-2 border-amber-400 bg-amber-500/35"
                            style={{
                              width: `${Math.max(
                                3,
                                (wallCalc.extraMarginWidthIn /
                                  wallCalc.productionWidthIn) *
                                  100
                              )}%`,
                            }}
                          />
                        )}

                      {/* Optional Sofa Scale Reference (84"W x 32"H) */}
                      {showSofaScale && wallCalc && !wallCalc.isSample && (
                        <div
                          className="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 rounded-t border border-b-0 border-white/70 bg-[#1b1b19]/75 px-2 py-1 text-center text-[9px] font-bold text-white"
                          style={{
                            width: `${Math.min(
                              92,
                              (84 / Math.max(wallCalc.productionWidthIn, 1)) * 100
                            )}%`,
                            height: `${Math.min(
                              70,
                              (32 / Math.max(wallCalc.productionHeightIn, 1)) * 100
                            )}%`,
                          }}
                        >
                          <div className="flex h-full items-center justify-center">
                            84&quot; Sofa Ref
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Ruler / Scale Bar */}
                    {wallCalc && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5 text-[11px] text-[#4a4943]">
                        <span>
                          Net:{" "}
                          <strong className="text-[#1b1b19]">
                            {wallCalc.productionWidthIn}&quot;W &times;{" "}
                            {wallCalc.productionHeightIn}&quot;H
                          </strong>{" "}
                          ({Math.round(wallCalc.productionWidthIn * 2.54)} &times;{" "}
                          {Math.round(wallCalc.productionHeightIn * 2.54)} cm)
                        </span>
                        {canDragCrop && !isSample && (
                          <span className="text-[#6a6a64]">
                            Drag preview to pan crop
                          </span>
                        )}
                      </div>
                    )}

                    {/* 23" Trim Allowance Legend */}
                    {wallCalc &&
                      !wallCalc.isSample &&
                      wallCalc.extraMarginWidthIn > 0 && (
                        <div className="flex items-center gap-2 rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-950">
                          <span className="h-3 w-3 shrink-0 rounded-xs border border-amber-500 bg-amber-400/50" />
                          <span>
                            <strong>
                              +{wallCalc.extraMarginWidthIn}&quot; trim allowance
                            </strong>{" "}
                            (amber strip) — panels print in 23&quot; net widths
                            (24&quot; physical with 1&quot; overlap).
                          </span>
                        </div>
                      )}

                    {selectedProduct.product_type === "WALL_MURAL" &&
                      !isSample && (
                        <div className="grid grid-cols-2 gap-3 rounded border border-[#dcd9ce] bg-white p-2.5 text-xs">
                          <div>
                            <label className="font-semibold text-[#1b1b19]">
                              Crop X ({Math.round(cropX * 100)}%)
                            </label>
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.01}
                              value={cropX}
                              onChange={(e) =>
                                setCropX(parseFloat(e.target.value))
                              }
                              className="mt-1 w-full accent-[#232a1c]"
                            />
                          </div>
                          <div>
                            <label className="font-semibold text-[#1b1b19]">
                              Crop Y ({Math.round(cropY * 100)}%)
                            </label>
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.01}
                              value={cropY}
                              onChange={(e) =>
                                setCropY(parseFloat(e.target.value))
                              }
                              className="mt-1 w-full accent-[#232a1c]"
                            />
                          </div>
                        </div>
                      )}
                  </div>
                )}
              </div>

              <div className="rounded border border-[#dcd9ce] bg-[#faf9f6] p-3 text-[11px] text-[#4a4943] space-y-1">
                <div className="font-bold text-[#1b1b19]">
                  Houston, TX (77096) &middot; HP Latex Certified
                </div>
                <p className="italic text-[#6a6a64]">
                  &ldquo;{HP_LATEX_CERTIFICATION_TEXT}&rdquo;
                </p>
              </div>
            </div>

            {/* Right 6 Cols: Step 1 (Specs) or Step 2 (Shipping & Checkout) */}
            <form onSubmit={handleCheckout} className="space-y-4 lg:col-span-6">
              {step === 1 ? (
                <>
                  {/* Production Mode Selector (Admin only; storefront stays in PRODUCE mode) */}
                  {!customerMode && (
                  <div className="space-y-2 rounded-md border border-[#dcd9ce] bg-[#f5f5f2] p-2.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setProductionMode("UPLOAD")}
                        className={`rounded px-2.5 py-2 text-[11px] font-bold transition ${
                          productionMode === "UPLOAD"
                            ? "bg-[#232a1c] text-white"
                            : "bg-white text-[#1b1b19] border border-[#dcd9ce]"
                        }`}
                      >
                        1. Upload Print/Cut File
                      </button>
                      <button
                        type="button"
                        onClick={() => setProductionMode("PRODUCE")}
                        className={`rounded px-2.5 py-2 text-[11px] font-bold transition ${
                          productionMode === "PRODUCE"
                            ? "bg-[#232a1c] text-white"
                            : "bg-white text-[#1b1b19] border border-[#dcd9ce]"
                        }`}
                      >
                        2. Produce in Studio
                      </button>
                    </div>

                    {productionMode === "UPLOAD" ? (
                      <div className="space-y-2">
                        <label
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDragUploadActive(true);
                          }}
                          onDragLeave={() => setDragUploadActive(false)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setDragUploadActive(false);
                            const file = e.dataTransfer.files?.[0];
                            if (file) handleUploadInspect(file);
                          }}
                          className={`flex cursor-pointer flex-col items-center justify-center rounded border-2 border-dashed p-3 text-center text-xs transition ${
                            dragUploadActive
                              ? "border-[#232a1c] bg-lime-50"
                              : "border-[#a7a394] bg-white hover:border-[#232a1c]"
                          }`}
                        >
                          <span className="font-bold text-[#1b1b19] text-[11px]">
                            {uploading
                              ? "Inspecting file..."
                              : "Drag & drop print/cut file or click to browse"}
                          </span>
                          <span className="mt-0.5 text-[10px] text-[#6a6a64]">
                            Supports .tif, .tiff, CutContour .pdf, .png, .jpg
                          </span>
                          <input
                            type="file"
                            accept=".tif,.tiff,.pdf,.png,.jpg,.jpeg,.webp"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleUploadInspect(file);
                              e.target.value = "";
                            }}
                            className="hidden"
                          />
                        </label>

                        {uploadedFileName && uploadInspection && (
                          <div className="flex items-center gap-2 rounded bg-emerald-50 p-2 border border-emerald-200 text-[11px] text-emerald-950">
                            {uploadedPreviewUrl && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={uploadedPreviewUrl}
                                alt="Upload preview"
                                className="h-10 w-10 rounded border object-contain bg-white"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="font-bold truncate">
                                ✓ {uploadedFileName}
                              </div>
                              <div>
                                {String(uploadInspection.prod_w_in)}&quot; &times;{" "}
                                {String(uploadInspection.prod_h_in)}&quot; &middot;{" "}
                                {String(uploadInspection.target_ppi)} PPI
                                {uploadInspection.has_cut_contour
                                  ? " · CutContour #00FF00 ✓"
                                  : ""}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center justify-between px-1 text-[11px] text-[#6a6a64]">
                        <span>23&quot; wallpaper / CutContour engine ready</span>
                        <Link
                          href="/production"
                          onClick={onClose}
                          className="font-bold text-[#232a1c] underline"
                        >
                          Open Production Studio &rarr;
                        </Link>
                      </div>
                    )}
                  </div>
                  )}

                  {/* Product-Specific Sizing & Material Controls */}
                  {selectedProduct.product_type === "WOOD_SIGN" ? (
                    <>
                      <div>
                        <label className="block text-xs font-bold text-[#1b1b19] mb-1.5">
                          Wood Wall Decor Width Tiers (12&quot; – 46&quot;)
                        </label>
                        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                          {pricingConfig.woodSignTiers.map((tier) => {
                            const active =
                              Math.round(enteredWidthIn) === tier.widthIn;
                            const sale = (
                              tier.listPriceUsd *
                              (1 - pricingConfig.discountPercent / 100)
                            ).toFixed(0);
                            return (
                              <button
                                type="button"
                                key={tier.widthIn}
                                onClick={() => setEnteredWidthIn(tier.widthIn)}
                                className={`rounded border p-2 text-left transition ${
                                  active
                                    ? "border-[#232a1c] bg-[#232a1c] text-white"
                                    : "border-[#dcd9ce] bg-[#f5f5f2] hover:bg-[#ebe9e1]"
                                }`}
                              >
                                <div className="text-xs font-bold">
                                  {tier.widthIn}&quot;W
                                </div>
                                <div
                                  className={`text-[11px] ${
                                    active ? "text-lime-200" : "text-[#6a6a64]"
                                  }`}
                                >
                                  ${sale} USD
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {woodCalc && (
                        <div
                          className={`rounded border px-3 py-2 text-xs font-semibold ${
                            woodCalc.fitsShippingBox
                              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                              : "border-red-200 bg-red-50 text-red-800"
                          }`}
                        >
                          30&quot; &times; 46&quot; Box Check: {woodCalc.widthIn}
                          &quot; &times; {woodCalc.heightIn}&quot; —{" "}
                          {woodCalc.fitsShippingBox
                            ? "OK ✓"
                            : "Exceeds max box!"}
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-bold text-[#1b1b19]">
                          Personalization Text (Max 14 chars)
                        </label>
                        <input
                          type="text"
                          maxLength={14}
                          required
                          value={personalizationText}
                          onChange={(e) =>
                            setPersonalizationText(e.target.value)
                          }
                          className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-3 py-1.5 text-sm font-bold uppercase"
                        />
                      </div>
                    </>
                  ) : selectedProduct.product_type === "STICKER" ||
                    selectedProduct.product_type === "POSTER" ? (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#6a6a64]">
                            Width (in)
                          </label>
                          <input
                            type="number"
                            min={2}
                            max={60}
                            value={enteredWidthIn}
                            onChange={(e) =>
                              setEnteredWidthIn(parseFloat(e.target.value) || 12)
                            }
                            className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5 text-sm font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#6a6a64]">
                            Height (in)
                          </label>
                          <input
                            type="number"
                            min={2}
                            max={60}
                            value={enteredHeightIn}
                            onChange={(e) =>
                              setEnteredHeightIn(
                                parseFloat(e.target.value) || 12
                              )
                            }
                            className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5 text-sm font-bold"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(selectedProduct.product_type === "STICKER"
                          ? [
                              { label: '4"×4"', w: 4, h: 4 },
                              { label: '8"×8"', w: 8, h: 8 },
                              { label: '12"×12"', w: 12, h: 12 },
                              { label: '24"×16"', w: 24, h: 16 },
                            ]
                          : [
                              { label: '12"×18"', w: 12, h: 18 },
                              { label: '18"×24"', w: 18, h: 24 },
                              { label: '24"×36"', w: 24, h: 36 },
                              { label: '30"×40"', w: 30, h: 40 },
                            ]
                        ).map((p) => (
                          <button
                            type="button"
                            key={p.label}
                            onClick={() => {
                              setEnteredWidthIn(p.w);
                              setEnteredHeightIn(p.h);
                            }}
                            className="rounded border border-[#dcd9ce] bg-[#f5f5f2] px-2.5 py-1 text-[11px] font-medium text-[#4a4943] hover:bg-[#ebe9e1]"
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-1.5 rounded bg-[#ebe9e1] p-1">
                        <button
                          type="button"
                          onClick={() => setIsSample(false)}
                          className={`rounded py-1.5 text-xs font-bold transition ${
                            !isSample
                              ? "bg-white text-[#1b1b19] shadow-2xs"
                              : "text-[#6a6a64]"
                          }`}
                        >
                          Custom Wall Size (23&quot; Step)
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsSample(true)}
                          className={`rounded py-1.5 text-xs font-bold transition ${
                            isSample
                              ? "bg-white text-[#1b1b19] shadow-2xs"
                              : "text-[#6a6a64]"
                          }`}
                        >
                          Try 20&quot; &times; 15&quot; Sample ($
                          {pricingConfig.samplePriceUsd})
                        </button>
                      </div>

                      {!isSample && (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-[#1b1b19]">
                              Wall Dimensions (Auto-rounds to 23&quot; steps)
                            </span>
                            <div className="flex gap-1 rounded border border-[#dcd9ce] bg-white p-0.5 text-[11px]">
                              <button
                                type="button"
                                onClick={() => setUnitMode("in")}
                                className={`rounded px-2 py-0.5 font-semibold ${
                                  unitMode === "in"
                                    ? "bg-[#232a1c] text-white"
                                    : "text-[#6a6a64]"
                                }`}
                              >
                                in
                              </button>
                              <button
                                type="button"
                                onClick={() => setUnitMode("cm")}
                                className={`rounded px-2 py-0.5 font-semibold ${
                                  unitMode === "cm"
                                    ? "bg-[#232a1c] text-white"
                                    : "text-[#6a6a64]"
                                }`}
                              >
                                cm
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-semibold text-[#6a6a64]">
                                Width ({unitMode})
                              </label>
                              <input
                                type="number"
                                min={23}
                                max={750}
                                value={
                                  unitMode === "in"
                                    ? enteredWidthIn
                                    : Math.round(enteredWidthIn * 2.54)
                                }
                                onChange={(e) => {
                                  const val = parseFloat(e.target.value) || 23;
                                  setEnteredWidthIn(
                                    unitMode === "in"
                                      ? val
                                      : Number((val / 2.54).toFixed(1))
                                  );
                                }}
                                className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5 text-sm font-bold"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-[#6a6a64]">
                                Height ({unitMode})
                              </label>
                              <input
                                type="number"
                                min={24}
                                max={600}
                                value={
                                  unitMode === "in"
                                    ? enteredHeightIn
                                    : Math.round(enteredHeightIn * 2.54)
                                }
                                onChange={(e) => {
                                  const val = parseFloat(e.target.value) || 24;
                                  setEnteredHeightIn(
                                    unitMode === "in"
                                      ? val
                                      : Number((val / 2.54).toFixed(1))
                                  );
                                }}
                                className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5 text-sm font-bold"
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {[
                              { label: '90"×64" → 92"', w: 90, h: 64 },
                              { label: '100"×96" → 115"', w: 100, h: 96 },
                              { label: '135"×94" → 138"', w: 135, h: 94 },
                            ].map((p) => (
                              <button
                                type="button"
                                key={p.label}
                                onClick={() => {
                                  setEnteredWidthIn(p.w);
                                  setEnteredHeightIn(p.h);
                                }}
                                className="rounded border border-[#dcd9ce] bg-[#f5f5f2] px-2 py-0.5 text-[11px] font-medium text-[#4a4943] hover:bg-[#ebe9e1]"
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                        </>
                      )}

                      {wallCalc && (
                        <div className="rounded border border-emerald-200 bg-emerald-50/80 p-2.5 text-xs">
                          <div className="flex items-center justify-between font-bold text-emerald-950">
                            <span>Net Production &amp; Receipt Stamp:</span>
                            <span className="rounded bg-[#232a1c] px-2 py-0.5 text-lime-200">
                              {wallCalc.stampSizeText}
                            </span>
                          </div>
                          {!wallCalc.isSample && (
                            <div className="mt-1 text-[11px] text-emerald-900">
                              {wallCalc.rollsRequired} panels &times; 23&quot;
                              net = {wallCalc.productionWidthIn}&quot;W &times;{" "}
                              {wallCalc.productionHeightIn}&quot;H
                            </div>
                          )}
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-bold text-[#1b1b19] mb-1.5">
                          Wallpaper Material Type
                        </label>
                        <div className="grid grid-cols-1 gap-1.5">
                          {WALLPAPER_MATERIALS.map((mat) => {
                            const active =
                              activeWallpaperMaterial.code === mat.code;
                            const mult =
                              pricingConfig.materialMultipliers[mat.code] ??
                              mat.multiplier;
                            const sqFtSale = (
                              pricingConfig.baseSqFtRateUsd *
                              mult *
                              (1 - pricingConfig.discountPercent / 100)
                            ).toFixed(2);
                            return (
                              <button
                                type="button"
                                key={mat.code}
                                onClick={() => setMaterial(mat.code)}
                                className={`rounded border p-2.5 text-left transition ${
                                  active
                                    ? "border-[#232a1c] bg-[#f5f5f2] ring-1 ring-[#232a1c]"
                                    : "border-[#dcd9ce] bg-white hover:border-[#b9b5a6]"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold text-[#1b1b19]">
                                    {mat.name}
                                  </span>
                                  <span className="rounded bg-[#ebe9e1] px-1.5 py-0.5 text-[10px] font-bold text-[#232a1c]">
                                    ${sqFtSale}/sq.ft
                                  </span>
                                </div>
                                <div className="mt-0.5 text-[10px] font-semibold text-[#4a4943]">
                                  {mat.application}
                                </div>
                                <div className="mt-0.5 text-[10px] text-[#6a6a64]">
                                  {mat.description}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  )}

                  {/* Quantity & Price Summary */}
                  <div className="flex items-center justify-between rounded border border-[#dcd9ce] bg-[#f5f5f2] px-3 py-2 text-xs">
                    <span className="font-bold text-[#1b1b19]">
                      Order Quantity
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                        className="flex h-6 w-6 items-center justify-center rounded border border-[#dcd9ce] bg-white font-bold text-[#1b1b19] hover:bg-[#ebe9e1]"
                      >
                        &minus;
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={quantity}
                        onChange={(e) =>
                          setQuantity(
                            Math.max(1, parseInt(e.target.value, 10) || 1)
                          )
                        }
                        className="w-12 rounded border border-[#dcd9ce] bg-white py-0.5 text-center font-bold text-[#1b1b19]"
                      />
                      <button
                        type="button"
                        onClick={() => setQuantity((q) => q + 1)}
                        className="flex h-6 w-6 items-center justify-center rounded border border-[#dcd9ce] bg-white font-bold text-[#1b1b19] hover:bg-[#ebe9e1]"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded bg-[#232a1c] p-3 text-white">
                    <div>
                      <div className="text-[11px] text-stone-300">
                        Total ({pricingConfig.discountPercent}% off
                        {quantity > 1 ? ` · ×${quantity}` : ""})
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-lg font-bold text-lime-200">
                          ${(activeSalePriceUsd * quantity).toFixed(2)} USD
                        </span>
                        <span className="text-xs text-stone-400 line-through">
                          ${(activeListPriceUsd * quantity).toFixed(2)}
                        </span>
                      </div>
                    </div>
                    <div className="text-right text-[11px] text-stone-300">
                      Free UPS Ground &middot; 77096
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {onAddToCart && (
                      <button
                        type="button"
                        onClick={() => {
                          const resolvedMat: MaterialCode =
                            selectedProduct.product_type === "WOOD_SIGN"
                              ? "mdf_6mm"
                              : selectedProduct.product_type === "STICKER"
                                ? "vinyl_sticker"
                                : selectedProduct.product_type === "POSTER"
                                  ? "archival_poster"
                                  : activeWallpaperMaterial.code;
                          const prodW = wallCalc
                            ? wallCalc.productionWidthIn
                            : woodCalc
                              ? woodCalc.widthIn
                              : stickerPosterCalc?.widthIn ?? enteredWidthIn;
                          const prodH = wallCalc
                            ? wallCalc.productionHeightIn
                            : woodCalc
                              ? woodCalc.heightIn
                              : stickerPosterCalc?.heightIn ?? enteredHeightIn;
                          const summaryLabel =
                            isWallpaper && isSample
                              ? `Sample 20"x15" · ${activeWallpaperMaterial.name}`
                              : selectedProduct.product_type === "WOOD_SIGN"
                                ? `${prodW}"x${prodH}" 6mm Wood${personalizationText ? ` ("${personalizationText}")` : ""}`
                                : `${prodW}"x${prodH}" · ${resolvedMat}`;
                          onAddToCart({
                            id: `cart-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                            productId: selectedProduct.id,
                            productTitle: selectedProduct.title,
                            productType: selectedProduct.product_type,
                            previewUrl: selectedProduct.preview_url,
                            material: resolvedMat,
                            isSample: isWallpaper ? isSample : false,
                            enteredWidthIn,
                            enteredHeightIn:
                              selectedProduct.product_type === "WOOD_SIGN"
                                ? woodCalc?.heightIn ?? enteredHeightIn
                                : enteredHeightIn,
                            cropX,
                            cropY,
                            personalizationText,
                            quantity,
                            unitPriceUsd: activeSalePriceUsd,
                            summaryLabel,
                          });
                          toast.success(`Added "${selectedProduct.title}" to cart.`);
                          onClose();
                        }}
                        className="flex-1 rounded border border-[#232a1c] bg-white hover:bg-[#ebe9e1] py-2.5 text-xs font-bold text-[#1b1b19] transition"
                      >
                        + Add to Cart
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="flex-1 rounded bg-[#84e12e] hover:bg-[#74cc24] py-2.5 text-xs font-bold text-[#1b1b19] shadow-2xs transition"
                    >
                      Continue to Shipping &rarr;
                    </button>
                  </div>
                </>
              ) : (
                /* Step 2: Locked Summary + Shipping Details */
                <>
                  <div className="rounded-md border border-[#dcd9ce] bg-[#f5f5f2] p-3.5 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#1b1b19]">
                        Order Spec Summary
                      </span>
                      <button
                        type="button"
                        onClick={() => setStep(1)}
                        className="text-[11px] font-bold text-[#232a1c] underline"
                      >
                        &larr; Edit Specs
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-[11px] text-[#4a4943]">
                      <div>
                        Product:{" "}
                        <strong className="text-[#1b1b19]">
                          {selectedProduct.product_type}
                        </strong>
                      </div>
                      <div>
                        Quantity:{" "}
                        <strong className="text-[#1b1b19]">{quantity}</strong>
                      </div>
                      <div>
                        Size:{" "}
                        <strong className="text-[#1b1b19]">
                          {wallCalc
                            ? wallCalc.stampSizeText
                            : woodCalc
                              ? woodCalc.stampSizeText
                              : stickerPosterCalc?.stampSizeText}
                        </strong>
                      </div>
                      <div>
                        Total:{" "}
                        <strong className="text-[#1b1b19]">
                          ${(activeSalePriceUsd * quantity).toFixed(2)} USD
                        </strong>
                      </div>
                    </div>
                    {isWallpaper && (
                      <div className="text-[11px] text-[#4a4943]">
                        Material:{" "}
                        <strong className="text-[#1b1b19]">
                          {activeWallpaperMaterial.name}
                        </strong>{" "}
                        ({activeWallpaperMaterial.application})
                      </div>
                    )}
                    {productionMode === "UPLOAD" && uploadedFileName && (
                      <div className="text-[11px] font-semibold text-emerald-800">
                        Uploaded Print File: {uploadedFileName}
                      </div>
                    )}
                  </div>

                  {/* Shipping Address */}
                  <div className="space-y-2.5 rounded-md border border-[#dcd9ce] bg-white p-4">
                    <div className="text-xs font-bold text-[#1b1b19]">
                      Shipping Details (Order Receipt &amp; GoShippo UPS)
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        value={buyerName}
                        onChange={(e) => setBuyerName(e.target.value)}
                        placeholder="Customer Name"
                        className="rounded border border-[#dcd9ce] px-2.5 py-2 text-xs"
                      />
                      <input
                        type="email"
                        required
                        value={buyerEmail}
                        onChange={(e) => setBuyerEmail(e.target.value)}
                        placeholder="Email"
                        className="rounded border border-[#dcd9ce] px-2.5 py-2 text-xs"
                      />
                    </div>
                    <input
                      type="text"
                      required
                      value={street1}
                      onChange={(e) => setStreet1(e.target.value)}
                      placeholder="Street Address"
                      className="w-full rounded border border-[#dcd9ce] px-2.5 py-2 text-xs"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="City"
                        className="rounded border border-[#dcd9ce] px-2.5 py-2 text-xs"
                      />
                      <input
                        type="text"
                        required
                        value={stateCode}
                        onChange={(e) => setStateCode(e.target.value)}
                        placeholder="State"
                        className="rounded border border-[#dcd9ce] px-2.5 py-2 text-xs"
                      />
                      <input
                        type="text"
                        required
                        value={zip}
                        onChange={(e) => setZip(e.target.value)}
                        placeholder="ZIP"
                        className="rounded border border-[#dcd9ce] px-2.5 py-2 text-xs"
                      />
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="rounded border border-red-200 bg-red-50 p-2 text-xs font-medium text-red-700">
                      {errorMsg}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="rounded border border-[#dcd9ce] bg-white px-4 py-2.5 text-xs font-bold text-[#1b1b19] hover:bg-[#f5f5f2]"
                    >
                      &larr; Back
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex-1 rounded bg-[#84e12e] hover:bg-[#74cc24] py-2.5 text-xs font-bold text-[#1b1b19] shadow-2xs disabled:opacity-50 transition"
                    >
                      {submitting
                        ? "Creating Order & Building Files..."
                        : "Create Order & Generate Files"}
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
