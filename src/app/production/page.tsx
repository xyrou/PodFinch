"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  calculateWallpaperOrder,
  WALLPAPER_MATERIALS,
  type MaterialCode,
} from "@/lib/pricing";
import type { OrderRecord, ProductRecord } from "@/lib/db";
import { useToast } from "@/components/ToastProvider";

interface StudioCollection {
  id: string;
  muralType: string;
  mode: string;
  rooms: string[];
  prefix: string;
  sampleUrl: string;
}

interface StudioJob {
  id: string;
  seedKeyword: string;
  collectionId: string;
  designMode: string;
  primaryRatio: string;
  createdAt: string;
  widthPx: number;
  heightPx: number;
  hasLocalMaster: boolean;
  masterPath: string | null;
  previewUrl: string | null;
  modelLabel: string;
}

type StudioTab = "BUILDER" | "LIBRARY" | "LIVE_STUDIO";
type BuilderOption = "SYSTEM_PRODUCE" | "CUSTOMER_UPLOAD";

function ProductionStudioContent() {
  const searchParams = useSearchParams();
  const initialOrderId = searchParams.get("orderId") ?? "";
  const toast = useToast();

  const [tab, setTab] = useState<StudioTab>("BUILDER");
  const [builderOption, setBuilderOption] =
    useState<BuilderOption>("SYSTEM_PRODUCE");
  const [dragActive, setDragActive] = useState(false);

  const [loading, setLoading] = useState(true);
  const [collections, setCollections] = useState<StudioCollection[]>([]);
  const [jobs, setJobs] = useState<StudioJob[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<ProductRecord[]>([]);
  const [muralServerRunning, setMuralServerRunning] = useState(false);
  const [muralServerUrl, setMuralServerUrl] = useState("http://localhost:5185");

  // Builder state
  const [selectedOrderId, setSelectedOrderId] =
    useState<string>(initialOrderId);
  const [sourceKind, setSourceKind] = useState<"MURAL_JOB" | "CATALOG">(
    "MURAL_JOB"
  );
  const [selectedJobId, setSelectedJobId] = useState<string>("");
  const [selectedCatalogId, setSelectedCatalogId] = useState<string>("");
  const [productType, setProductType] = useState<
    "WALL_MURAL" | "SEAMLESS_ROLL" | "POSTER"
  >("WALL_MURAL");
  const [material, setMaterial] = useState<MaterialCode>("traditional_nonwoven");
  const [unit, setUnit] = useState<"in" | "cm">("in");
  const [widthIn, setWidthIn] = useState<number>(90);
  const [heightIn, setHeightIn] = useState<number>(64);
  const [isSample, setIsSample] = useState<boolean>(false);
  const [fullRes, setFullRes] = useState<boolean>(false);

  // Upload state (Option 1)
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastOutput, setLastOutput] = useState<Record<string, unknown> | null>(
    null
  );

  const loadStudioData = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/production-studio");
      const data = await res.json();
      if (data.ok) {
        setCollections(data.collections ?? []);
        const jobsArr: StudioJob[] = data.jobs ?? [];
        setJobs(jobsArr);
        setOrders(data.orders ?? []);
        setCatalogProducts(data.catalogProducts ?? []);
        setMuralServerRunning(Boolean(data.muralServerRunning));
        if (data.muralServerUrl) setMuralServerUrl(data.muralServerUrl);

        if (!selectedJobId && jobsArr.length > 0) {
          const firstLocal = jobsArr.find((j) => j.hasLocalMaster) ?? jobsArr[0];
          setSelectedJobId(firstLocal.id);
        }
        if (!selectedCatalogId && data.catalogProducts?.length > 0) {
          setSelectedCatalogId(data.catalogProducts[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStudioData();
  }, []);

  // Sync builder dimensions/material when an Order is selected
  useEffect(() => {
    if (!selectedOrderId || orders.length === 0) return;
    const ord = orders.find((o) => o.id === selectedOrderId);
    if (!ord) return;
    if (
      ord.product_type === "WALL_MURAL" ||
      ord.product_type === "SEAMLESS_ROLL" ||
      ord.product_type === "POSTER"
    ) {
      setProductType(ord.product_type);
    }
    if (WALLPAPER_MATERIALS.some((m) => m.code === ord.material)) {
      setMaterial(ord.material);
    }
    setWidthIn(ord.customer_w_in);
    setHeightIn(ord.customer_h_in);
    setIsSample(ord.is_sample === 1);
  }, [selectedOrderId, orders]);

  const activeJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) ?? jobs[0] ?? null,
    [jobs, selectedJobId]
  );

  const activeCatalog = useMemo(
    () =>
      catalogProducts.find((p) => p.id === selectedCatalogId) ??
      catalogProducts[0] ??
      null,
    [catalogProducts, selectedCatalogId]
  );

  const wallCalc = useMemo(() => {
    if (productType === "POSTER") return null;
    return calculateWallpaperOrder({
      productType,
      enteredWidthIn: widthIn,
      enteredHeightIn: heightIn,
      material,
      isSample,
    });
  }, [productType, widthIn, heightIn, material, isSample]);

  // Wallpaper-Mural-Automation Print Quality formulas (PrintScreen.tsx parity)
  const masterWidthPx =
    sourceKind === "MURAL_JOB" ? activeJob?.widthPx ?? 3840 : 6000;
  const masterHeightPx =
    sourceKind === "MURAL_JOB" ? activeJob?.heightPx ?? 2160 : 4500;
  const masterAspect = masterWidthPx / Math.max(1, masterHeightPx);
  const targetProdW = wallCalc ? wallCalc.productionWidthIn : widthIn;
  const targetProdH = wallCalc ? wallCalc.productionHeightIn : heightIn;
  const targetAspect = targetProdW / Math.max(1, targetProdH);
  const keptRatio =
    masterAspect > targetAspect
      ? targetAspect / masterAspect
      : masterAspect / targetAspect;
  const cropLossPct = Math.round(Math.max(0, 1 - keptRatio) * 100);
  const effectiveMasterDpi = Math.round(
    masterWidthPx / Math.max(1, targetProdW)
  );
  const uncompressedGb = (
    (targetProdW * 150 * targetProdH * 150 * 3) /
    1024 ** 3
  ).toFixed(2);

  const dpiTrafficLight =
    effectiveMasterDpi >= 150
      ? {
          label: "Optimal Print Quality",
          cardCls: "border-emerald-300 bg-emerald-50",
          textCls: "text-emerald-900",
        }
      : effectiveMasterDpi >= 100
        ? {
            label: "Acceptable — Standard Viewing",
            cardCls: "border-amber-300 bg-amber-50",
            textCls: "text-amber-900",
          }
        : {
            label: "Low Resolution — Upscale Recommended",
            cardCls: "border-red-300 bg-red-50",
            textCls: "text-red-900",
          };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      const msg = "Please select a Print or CutContour file to upload first.";
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const fd = new FormData();
      fd.append("file", uploadFile);
      if (selectedOrderId) fd.append("orderId", selectedOrderId);
      fd.append("productType", productType);
      fd.append("widthIn", String(widthIn));
      fd.append("heightIn", String(heightIn));

      const res = await fetch("/api/upload-print", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Upload failed.");

      setLastOutput(data.inspection ?? data);
      if (data.orders) setOrders(data.orders);
      const msg = selectedOrderId
        ? `Uploaded file (${data.print_file}) attached to ${selectedOrderId} and KayraPrints Order Receipt PDF generated.`
        : `File inspected (${data.uploadedFileName}) — Preview ready!`;
      setStatusMsg(msg);
      toast.success(msg);
    } catch (err) {
      const msg = (err as Error).message;
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleProduceFromSystem = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const res = await fetch("/api/production-studio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "produce_from_job",
          jobId: sourceKind === "MURAL_JOB" ? activeJob?.id : undefined,
          catalogProductId:
            sourceKind === "CATALOG" ? activeCatalog?.id : undefined,
          orderId: selectedOrderId || undefined,
          productType,
          widthIn,
          heightIn,
          material,
          isSample,
          fullRes,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok)
        throw new Error(data.error || "Production failed.");

      setLastOutput(data.production ?? data);
      if (data.orders) setOrders(data.orders);
      const msg = selectedOrderId
        ? `Print TIFF/PDF and KayraPrints Order Receipt PDF generated for ${selectedOrderId}.`
        : `Studio production bundle ready: ${data.production?.print_file}`;
      setStatusMsg(msg);
      toast.success(msg);
    } catch (err) {
      const msg = (err as Error).message;
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleStartMuralServer = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/production-studio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start_mural_server" }),
      });
      const data = await res.json();
      setMuralServerRunning(Boolean(data.running));
      if (data.running) {
        toast.success("LogicaPod Mural Studio is running on port 5185.");
      } else {
        const msg =
          "Port 5185 is not open yet; wait a few seconds and refresh the page.";
        setErrorMsg(msg);
        toast.info(msg);
      }
    } catch (err) {
      const msg = (err as Error).message;
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 text-center text-sm text-[#6a6a64]">
        Loading Production Studio &amp; wallpaper-mural-automation...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-[#1b1b19]">
              Production Studio
            </h1>
            <span className="rounded bg-[#232a1c] px-2.5 py-0.5 text-[11px] font-bold text-lime-200">
              D:\wallpaper automation\wallpaper-mural-automation Connected
            </span>
          </div>
          <p className="mt-1 text-xs text-[#6a6a64]">
            <strong>Option 1:</strong> Upload a customer-ready print or cut file
            (.tif / CutContour .pdf / .png) to generate the Order Receipt PDF ·{" "}
            <strong>Option 2:</strong> Produce in-system with the LogicaPod
            Mural Studio engine.
          </p>
        </div>

        <Link
          href="/orders"
          className="rounded-sm border border-[#dcd9ce] bg-white px-4 py-2 text-xs font-bold text-[#1b1b19] hover:bg-[#ebe9e1]"
        >
          &larr; Back to Orders
        </Link>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#e5e3db] pb-3">
        {(
          [
            {
              id: "BUILDER",
              label: "1. Print & Upload Production Pipeline",
            },
            {
              id: "LIBRARY",
              label: `2. Mural Studio Job Library (${jobs.length} Jobs · ${collections.length} Collections)`,
            },
            {
              id: "LIVE_STUDIO",
              label: "3. LogicaPod Mural Studio Live UI (:5185)",
            },
          ] as const
        ).map((t) => (
          <button
            type="button"
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-md px-3.5 py-2 text-xs font-bold transition ${
              tab === t.id
                ? "bg-[#232a1c] text-white"
                : "border border-[#dcd9ce] bg-white text-[#4a4943] hover:bg-[#ebe9e1]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {statusMsg && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-950">
          <span>{statusMsg}</span>
          {selectedOrderId && (
            <Link
              href={`/orders?highlight=${encodeURIComponent(selectedOrderId)}`}
              className="rounded bg-[#232a1c] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#2f3826]"
            >
              View Bound Order &rarr;
            </Link>
          )}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-sm border border-red-300 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900">
          {errorMsg}
        </div>
      )}

      {/* TAB 1: Print & Upload Production Builder */}
      {tab === "BUILDER" && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          {/* Left 7 Cols: Option Selector + Form */}
          <div className="md:col-span-7 space-y-5 rounded-sm border border-[#dcd9ce] bg-white p-6">
            {/* Target Order Binding */}
            <div>
              <label className="block text-xs font-bold text-[#1b1b19]">
                Target Order (Optional — Attaches KayraPrints Bundle to Selected Order)
              </label>
              <select
                value={selectedOrderId}
                onChange={(e) => setSelectedOrderId(e.target.value)}
                className="mt-1.5 w-full rounded border border-[#dcd9ce] bg-[#f5f5f2] px-3 py-2 text-xs font-semibold text-[#1b1b19]"
              >
                <option value="">
                  Standalone Studio Run (Test / Export Without Binding to an Order)
                </option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    #{o.order_number} · {o.buyer_name} · {o.product_type} (
                    {o.prod_w_in}&quot;×{o.prod_h_in}&quot;)
                  </option>
                ))}
              </select>
            </div>

            {/* Two Required Production Options */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setBuilderOption("CUSTOMER_UPLOAD")}
                className={`rounded-md border p-3.5 text-left transition ${
                  builderOption === "CUSTOMER_UPLOAD"
                    ? "border-[#232a1c] bg-[#232a1c] text-white"
                    : "border-[#dcd9ce] bg-[#f5f5f2] text-[#1b1b19] hover:bg-[#ebe9e1]"
                }`}
              >
                <div className="text-xs font-extrabold">
                  Option 1: Upload Ready Print/Cut File
                </div>
                <div
                  className={`mt-1 text-[11px] ${
                    builderOption === "CUSTOMER_UPLOAD"
                      ? "text-stone-200"
                      : "text-[#6a6a64]"
                  }`}
                >
                  Upload a customer or designer TIFF / CutContour PDF / PNG file
                  and generate the Order Receipt PDF.
                </div>
              </button>

              <button
                type="button"
                onClick={() => setBuilderOption("SYSTEM_PRODUCE")}
                className={`rounded-md border p-3.5 text-left transition ${
                  builderOption === "SYSTEM_PRODUCE"
                    ? "border-[#232a1c] bg-[#232a1c] text-white"
                    : "border-[#dcd9ce] bg-[#f5f5f2] text-[#1b1b19] hover:bg-[#ebe9e1]"
                }`}
              >
                <div className="text-xs font-extrabold">
                  Option 2: Produce in System (Mural Studio)
                </div>
                <div
                  className={`mt-1 text-[11px] ${
                    builderOption === "SYSTEM_PRODUCE"
                      ? "text-stone-200"
                      : "text-[#6a6a64]"
                  }`}
                >
                  Build 23&quot;-multiple TIFF/PNG print files from
                  wallpaper-mural-automation jobs or catalog masters.
                </div>
              </button>
            </div>

            {/* Option 1 Form: Drag & Drop Upload File */}
            {builderOption === "CUSTOMER_UPLOAD" ? (
              <form
                onSubmit={handleUploadSubmit}
                className="space-y-4 rounded-md border border-[#dcd9ce] bg-[#faf9f6] p-5"
              >
                <div>
                  <div className="text-xs font-bold text-[#1b1b19]">
                    Prepared Print / Cut File (.tif, .tiff, .pdf, .png, .jpg)
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#6a6a64]">
                    When uploading a PDF, the system automatically verifies the{" "}
                    <code>CutContour</code> (#00FF00) layer, hides the cut path
                    on the preview, and builds the KayraPrints Order Receipt PDF.
                  </p>
                </div>

                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) setUploadFile(file);
                  }}
                  className={`flex cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed p-6 text-center transition ${
                    dragActive
                      ? "border-[#232a1c] bg-lime-50"
                      : "border-[#a7a394] bg-white hover:border-[#232a1c]"
                  }`}
                >
                  <span className="text-xs font-bold text-[#1b1b19]">
                    Drag &amp; drop your print/cut file here, or click to browse
                  </span>
                  <span className="mt-1 text-[11px] text-[#6a6a64]">
                    Accepts TIFF, CutContour PDF, PNG, JPG, or WebP
                  </span>
                  <input
                    type="file"
                    accept=".tif,.tiff,.pdf,.png,.jpg,.jpeg,.webp"
                    onChange={(e) =>
                      setUploadFile(e.target.files?.[0] ?? null)
                    }
                    className="hidden"
                  />
                </label>

                {uploadFile && (
                  <div className="flex items-center justify-between gap-2 rounded border border-[#dcd9ce] bg-white px-3 py-2 text-xs">
                    <span className="truncate">
                      Selected: <strong>{uploadFile.name}</strong> (
                      {(uploadFile.size / (1024 * 1024)).toFixed(2)} MB)
                    </span>
                    <button
                      type="button"
                      onClick={() => setUploadFile(null)}
                      className="shrink-0 rounded border border-[#dcd9ce] bg-[#f5f5f2] px-2 py-0.5 text-[11px] font-semibold text-[#4a4943] hover:bg-[#ebe9e1]"
                    >
                      Clear
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy || !uploadFile}
                  className="w-full rounded bg-[#84e12e] py-2.5 text-xs font-bold text-[#1b1b19] hover:bg-[#74cc24] disabled:opacity-50"
                >
                  {busy
                    ? "Inspecting File & Building Receipt PDF..."
                    : "Upload File, Verify & Generate KayraPrints Receipt PDF"}
                </button>
              </form>
            ) : (
              /* Option 2 Form: In-System Mural Studio Production */
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSourceKind("MURAL_JOB")}
                    className={`rounded px-3 py-1.5 text-xs font-bold ${
                      sourceKind === "MURAL_JOB"
                        ? "bg-[#4e5245] text-white"
                        : "border border-[#dcd9ce] bg-[#f5f5f2] text-[#1b1b19]"
                    }`}
                  >
                    wallpaper-mural-automation Jobs ({jobs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSourceKind("CATALOG")}
                    className={`rounded px-3 py-1.5 text-xs font-bold ${
                      sourceKind === "CATALOG"
                        ? "bg-[#4e5245] text-white"
                        : "border border-[#dcd9ce] bg-[#f5f5f2] text-[#1b1b19]"
                    }`}
                  >
                    Catalog Masters ({catalogProducts.length})
                  </button>
                </div>

                {sourceKind === "MURAL_JOB" ? (
                  <div>
                    <label className="block text-xs font-bold text-[#1b1b19]">
                      Select Mural Studio Master Design
                    </label>
                    <select
                      value={activeJob?.id ?? ""}
                      onChange={(e) => setSelectedJobId(e.target.value)}
                      className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-3 py-2 text-xs font-medium"
                    >
                      {jobs.map((j) => (
                        <option key={j.id} value={j.id}>
                          {j.seedKeyword} · ({j.collectionId}) ·{" "}
                          {j.widthPx}×{j.heightPx}{" "}
                          {j.hasLocalMaster ? "[Full Master ✓]" : "[Thumb]"}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-bold text-[#1b1b19]">
                      Select Catalog Master Design
                    </label>
                    <select
                      value={activeCatalog?.id ?? ""}
                      onChange={(e) => setSelectedCatalogId(e.target.value)}
                      className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-3 py-2 text-xs font-medium"
                    >
                      {catalogProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title} ({p.product_type})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[#4a4943]">
                      Product Type
                    </label>
                    <select
                      value={productType}
                      onChange={(e) =>
                        setProductType(
                          e.target.value as
                            | "WALL_MURAL"
                            | "SEAMLESS_ROLL"
                            | "POSTER"
                        )
                      }
                      className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <option value="WALL_MURAL">
                        Wallpaper · Wall Mural (23&quot; Multiples)
                      </option>
                      <option value="SEAMLESS_ROLL">
                        Wallpaper · Seamless Roll (23&quot; Net)
                      </option>
                      <option value="POSTER">
                        Poster · Archival 300 PPI
                      </option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#4a4943]">
                      Wallpaper Material
                    </label>
                    <select
                      value={material}
                      onChange={(e) =>
                        setMaterial(e.target.value as MaterialCode)
                      }
                      className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5 text-xs font-semibold"
                    >
                      {WALLPAPER_MATERIALS.map((m) => (
                        <option key={m.code} value={m.code}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block text-[11px] font-bold text-[#4a4943]">
                      Width ({unit})
                    </label>
                    <input
                      type="number"
                      value={
                        unit === "in" ? widthIn : Math.round(widthIn * 2.54)
                      }
                      onChange={(e) => {
                        const v = parseFloat(e.target.value) || 23;
                        setWidthIn(
                          unit === "in" ? v : Number((v / 2.54).toFixed(1))
                        );
                      }}
                      className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5 text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#4a4943]">
                      Height ({unit})
                    </label>
                    <input
                      type="number"
                      value={
                        unit === "in" ? heightIn : Math.round(heightIn * 2.54)
                      }
                      onChange={(e) => {
                        const v = parseFloat(e.target.value) || 24;
                        setHeightIn(
                          unit === "in" ? v : Number((v / 2.54).toFixed(1))
                        );
                      }}
                      className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5 text-xs font-bold"
                    />
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setUnit("in")}
                      className={`flex-1 rounded border py-1.5 text-xs font-bold ${
                        unit === "in"
                          ? "border-[#232a1c] bg-[#232a1c] text-white"
                          : "border-[#dcd9ce] bg-white"
                      }`}
                    >
                      in
                    </button>
                    <button
                      type="button"
                      onClick={() => setUnit("cm")}
                      className={`flex-1 rounded border py-1.5 text-xs font-bold ${
                        unit === "cm"
                          ? "border-[#232a1c] bg-[#232a1c] text-white"
                          : "border-[#dcd9ce] bg-white"
                      }`}
                    >
                      cm
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isSample}
                      onChange={(e) => setIsSample(e.target.checked)}
                    />
                    <span>20&quot; × 15&quot; Sample (300 DPI)</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fullRes}
                      onChange={(e) => setFullRes(e.target.checked)}
                    />
                    <span>Full 150 PPI High-Resolution TIFF</span>
                  </label>
                </div>

                {/* Live Quality Specs with Traffic-Light DPI Indicator */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                  <div className="rounded border border-[#dcd9ce] bg-[#f5f5f2] p-2.5">
                    <div className="text-[10px] font-semibold text-[#6a6a64]">
                      23&quot; PRODUCTION SIZE
                    </div>
                    <div className="font-extrabold text-[#1b1b19]">
                      {targetProdW}&quot; &times; {targetProdH}&quot;
                    </div>
                    {wallCalc && !wallCalc.isSample && (
                      <div className="text-[10px] text-emerald-800">
                        {wallCalc.rollsRequired} Panels &times; 23&quot;
                      </div>
                    )}
                  </div>
                  <div className={`rounded border p-2.5 ${dpiTrafficLight.cardCls}`}>
                    <div className="text-[10px] font-semibold opacity-80">
                      EFFECTIVE MASTER DPI
                    </div>
                    <div className={`font-extrabold ${dpiTrafficLight.textCls}`}>
                      {effectiveMasterDpi} PPI
                    </div>
                    <div className={`text-[10px] font-semibold ${dpiTrafficLight.textCls}`}>
                      {dpiTrafficLight.label}
                    </div>
                  </div>
                  <div className="rounded border border-[#dcd9ce] bg-[#f5f5f2] p-2.5">
                    <div className="text-[10px] font-semibold text-[#6a6a64]">
                      CROP LOSS
                    </div>
                    <div className="font-extrabold text-[#1b1b19]">
                      {cropLossPct}%
                    </div>
                    <div className="text-[10px] text-[#6a6a64]">
                      Source: {masterWidthPx} px
                    </div>
                  </div>
                  <div className="rounded border border-[#dcd9ce] bg-[#f5f5f2] p-2.5">
                    <div className="text-[10px] font-semibold text-[#6a6a64]">
                      RAW TIFF ESTIMATE
                    </div>
                    <div className="font-extrabold text-[#1b1b19]">
                      {uncompressedGb} GB
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleProduceFromSystem}
                  disabled={busy}
                  className="w-full rounded bg-[#84e12e] py-3 text-xs font-bold text-[#1b1b19] hover:bg-[#74cc24] disabled:opacity-50"
                >
                  {busy
                    ? "Building Print TIFF & KayraPrints Receipt..."
                    : "Generate Print TIFF + KayraPrints Order Receipt PDF"}
                </button>
              </div>
            )}
          </div>

          {/* Right 5 Cols: Active Master Preview & Generated Output */}
          <div className="md:col-span-5 space-y-4 rounded-sm border border-[#dcd9ce] bg-white p-5">
            <div className="text-xs font-bold text-[#1b1b19]">
              Active Artwork / Production Preview
            </div>

            {lastOutput?.preview_file ? (
              <div className="space-y-3">
                <div className="aspect-[4/3] w-full overflow-hidden rounded border border-[#dcd9ce] bg-[#f5f5f2]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/files/${encodeURIComponent(String(lastOutput.preview_file))}`}
                    alt="Generated preview"
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="rounded border border-emerald-200 bg-emerald-50 p-3 text-xs space-y-1.5">
                  <div className="font-bold text-emerald-950">
                    Bundle Ready: {String(lastOutput.print_file)}
                  </div>
                  <div className="text-[11px] text-emerald-900">
                    Dimensions: {String(lastOutput.prod_w_in)}&quot; ×{" "}
                    {String(lastOutput.prod_h_in)}&quot; · PPI:{" "}
                    {String(lastOutput.target_ppi)} ·{" "}
                    {String(lastOutput.file_size_mb)} MB
                    {lastOutput.has_cut_contour ? " · CutContour #00FF00 ✓" : ""}
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <a
                      href={`/api/files/${encodeURIComponent(String(lastOutput.print_file))}?download=1`}
                      className="rounded bg-[#232a1c] px-3 py-1.5 text-[11px] font-bold text-white"
                    >
                      Download Print / Cut File
                    </a>
                    {Boolean(lastOutput.receipt_file) && (
                      <a
                        href={`/api/files/${encodeURIComponent(String(lastOutput.receipt_file))}?download=1`}
                        className="rounded border border-[#232a1c] bg-white px-3 py-1.5 text-[11px] font-bold text-[#232a1c]"
                      >
                        Download Receipt PDF
                      </a>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="aspect-[4/3] w-full overflow-hidden rounded border border-[#dcd9ce] bg-[#f5f5f2]">
                  {(sourceKind === "MURAL_JOB"
                    ? activeJob?.previewUrl
                    : activeCatalog?.preview_url) && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={
                        (sourceKind === "MURAL_JOB"
                          ? activeJob?.previewUrl
                          : activeCatalog?.preview_url) ?? ""
                      }
                      alt="Selected artwork"
                      className="h-full w-full object-contain"
                    />
                  )}
                </div>
                <div className="text-[11px] text-[#6a6a64]">
                  {sourceKind === "MURAL_JOB" && activeJob
                    ? `${activeJob.seedKeyword} · ${activeJob.modelLabel} (${activeJob.widthPx}×${activeJob.heightPx})`
                    : activeCatalog?.title}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Mural Studio Library (data/jobs & collections.json) */}
      {tab === "LIBRARY" && (
        <div className="space-y-8">
          <section className="space-y-3">
            <h2 className="text-base font-bold text-[#1b1b19]">
              wallpaper-mural-automation Job Library (Recent Jobs)
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {jobs.slice(0, 16).map((j) => (
                <div
                  key={j.id}
                  className="flex flex-col justify-between rounded-sm border border-[#dcd9ce] bg-white p-3"
                >
                  <div>
                    <div className="relative aspect-square w-full overflow-hidden rounded-sm bg-[#ebe9e1]">
                      {j.previewUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={j.previewUrl}
                          alt={j.seedKeyword}
                          className="h-full w-full object-cover"
                        />
                      )}
                      <span className="absolute left-2 top-2 rounded bg-[#1f261b]/85 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {j.hasLocalMaster ? "Full Master" : "Thumb"}
                      </span>
                    </div>
                    <div className="mt-2.5 text-xs font-bold text-[#1b1b19] line-clamp-1">
                      {j.seedKeyword}
                    </div>
                    <div className="text-[10px] text-[#6a6a64]">
                      {j.collectionId} · {j.widthPx}×{j.heightPx}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSourceKind("MURAL_JOB");
                      setSelectedJobId(j.id);
                      setTab("BUILDER");
                      setBuilderOption("SYSTEM_PRODUCE");
                    }}
                    className="mt-2.5 w-full rounded bg-[#232a1c] py-1.5 text-[11px] font-bold text-white hover:bg-[#2f3826]"
                  >
                    Load into Production Builder
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-bold text-[#1b1b19]">
              Style Collections (collections.json)
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3.5">
              {collections.map((col) => (
                <div
                  key={col.id}
                  className="overflow-hidden rounded-sm border border-[#dcd9ce] bg-white"
                >
                  <div className="aspect-square w-full bg-[#ebe9e1]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={col.sampleUrl}
                      alt={col.id}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="p-2">
                    <div className="text-[11px] font-bold text-[#1b1b19] truncate">
                      {col.id}
                    </div>
                    <div className="text-[10px] text-[#6a6a64]">
                      {col.mode} · {col.muralType}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: Embedded LogicaPod Mural Studio (:5185) */}
      {tab === "LIVE_STUDIO" && (
        <div className="space-y-4 rounded-sm border border-[#dcd9ce] bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#1b1b19]">
                LogicaPod Mural Studio (D:\wallpaper automation\wallpaper-mural-automation)
              </h2>
              <p className="text-xs text-[#6a6a64]">
                Status:{" "}
                <strong
                  className={
                    muralServerRunning ? "text-emerald-700" : "text-amber-700"
                  }
                >
                  {muralServerRunning
                    ? `Running (${muralServerUrl})`
                    : "Stopped (Port 5185)"}
                </strong>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {!muralServerRunning && (
                <button
                  type="button"
                  onClick={handleStartMuralServer}
                  disabled={busy}
                  className="rounded bg-[#84e12e] px-4 py-2 text-xs font-bold text-[#1b1b19] hover:bg-[#74cc24]"
                >
                  {busy ? "Starting..." : "Start Port 5185 Server"}
                </button>
              )}
              <a
                href={muralServerUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded border border-[#dcd9ce] bg-white px-4 py-2 text-xs font-bold text-[#1b1b19] hover:bg-[#f5f5f2]"
              >
                Open in New Tab ({muralServerUrl})
              </a>
            </div>
          </div>

          {muralServerRunning ? (
            <iframe
              src={muralServerUrl}
              title="LogicaPod Mural Studio"
              className="h-[75vh] w-full rounded border border-[#dcd9ce] bg-[#f5f5f2]"
            />
          ) : (
            <div className="rounded border border-dashed border-[#dcd9ce] bg-[#faf9f6] p-10 text-center text-xs text-[#6a6a64]">
              Click <strong>&ldquo;Start Port 5185 Server&rdquo;</strong> above
              to launch the full AI generation, seam-fix, and mockup studio.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ProductionStudioPage() {
  return (
    <Suspense
      fallback={
        <div className="py-16 text-center text-sm text-[#6a6a64]">
          Loading Production Studio...
        </div>
      }
    >
      <ProductionStudioContent />
    </Suspense>
  );
}
