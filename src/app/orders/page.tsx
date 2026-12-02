"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  DEFAULT_PRICING_CONFIG,
  type PricingFormulaConfig,
} from "@/lib/pricing";
import type {
  CatalogVariantRecord,
  OrderRecord,
  ProductRecord,
} from "@/lib/db";
import { ProductStudioModal } from "@/components/ProductStudioModal";
import {
  OrderDetailDrawer,
  type TrackingEmailDraft,
} from "@/components/OrderDetailDrawer";
import { CsvImportModal } from "@/components/CsvImportModal";
import { JobQueueDrawer } from "@/components/JobQueueDrawer";
import { useToast } from "@/components/ToastProvider";

const MATERIAL_DISPLAY: Record<string, string> = {
  traditional_nonwoven: "Traditional Textile",
  "3m_vinyl": "3M Smooth Vinyl",
  textured_peel_stick: "Peel & Stick Canvas",
  mdf_6mm: "6mm Wood Wall Decor",
  vinyl_sticker: "Custom Vinyl Sticker",
  archival_poster: "Fine Art Poster",
};

type OrderTab = "ALL_ORDERS" | "MARKETPLACE";
type StatusPill =
  | "ALL"
  | "ACTION_REQUIRED"
  | "UNMATCHED_SKU"
  | "ON_HOLD"
  | "IN_PRODUCTION"
  | "READY"
  | "SHIPPED"
  | "PENDING_PAYMENT";

function safeParseJson(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function orderNeedsAttention(ord: OrderRecord): boolean {
  if (ord.stage === "SHIPPED") return false;
  return (
    !ord.print_file ||
    !ord.receipt_file ||
    !ord.label_file ||
    ord.payment_status === "PENDING" ||
    ord.sku_match_status === "UNMATCHED" ||
    ord.sku_match_status === "SUGGESTED"
  );
}

function mapUrlFilterToPill(raw: string | null): StatusPill {
  switch ((raw ?? "").toLowerCase()) {
    case "action_required":
      return "ACTION_REQUIRED";
    case "unmatched_sku":
      return "UNMATCHED_SKU";
    case "in_production":
      return "IN_PRODUCTION";
    case "ready":
      return "READY";
    case "shipped":
      return "SHIPPED";
    case "pending":
      return "PENDING_PAYMENT";
    case "on_hold":
      return "ON_HOLD";
    default:
      return "ALL";
  }
}

function OrdersCenterContent() {
  const searchParams = useSearchParams();
  const highlightId = searchParams.get("highlight");
  const filterParam = searchParams.get("filter");
  const toast = useToast();

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [variants, setVariants] = useState<CatalogVariantRecord[]>([]);
  const [pricingConfig, setPricingConfig] = useState<PricingFormulaConfig>(
    DEFAULT_PRICING_CONFIG
  );
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<OrderTab>("ALL_ORDERS");
  const [statusPill, setStatusPill] = useState<StatusPill>(() =>
    mapUrlFilterToPill(filterParam)
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFilter, setDateFilter] = useState("ANYTIME");
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});

  const [drawerOrderId, setDrawerOrderId] = useState<string | null>(null);
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState<string>("");
  const [createOrderOpen, setCreateOrderOpen] = useState(false);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [jobQueueOpen, setJobQueueOpen] = useState(false);
  const [activeJobCount, setActiveJobCount] = useState(0);

  useEffect(() => {
    if (filterParam) {
      setStatusPill(mapUrlFilterToPill(filterParam));
    }
  }, [filterParam]);

  useEffect(() => {
    if (!previewPdfUrl) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreviewPdfUrl(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previewPdfUrl]);

  const loadOrders = async () => {
    try {
      const res = await fetch("/api/orders");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load orders.");
      setOrders(data.orders ?? []);
    } catch (err) {
      toast.error(`Error loading orders: ${(err as Error).message}`);
    } finally {
      setLoading(false);
    }
  };

  const refreshActiveJobCount = async () => {
    try {
      const res = await fetch("/api/jobs");
      if (!res.ok) return;
      const data = await res.json();
      if (data.summary) {
        setActiveJobCount(
          Number(data.summary.queued ?? 0) + Number(data.summary.running ?? 0)
        );
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadOrders();
    refreshActiveJobCount();
    fetch("/api/catalog")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.products) setProducts(data.products);
        if (data?.pricingConfig) setPricingConfig(data.pricingConfig);
      })
      .catch(() => {});
    fetch("/api/catalog/variants")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.variants) setVariants(data.variants);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleGenerateFiles = async (
    orderId: string,
    fullRes = false,
    renderNameBanner = false
  ) => {
    setBusyId(orderId);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate_files",
          orderId,
          fullRes,
          renderNameBanner,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error);
      setOrders(data.orders ?? []);
      toast.success(
        `Generated Print file & KayraPrints Receipt PDF for ${orderId}.`
      );
    } catch (e) {
      toast.error(`Generation Error: ${(e as Error).message}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleLinkOrderItem = async (params: {
    orderId: string;
    itemId: string;
    productId: string;
    variantSku?: string;
    rememberMapping: boolean;
  }) => {
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "link_order_item",
          ...params,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Link failed.");
      if (data.orders) setOrders(data.orders);
      toast.success("Linked SKU/design & unlocked production.");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const handleCreateSplitLabels = async (orderId: string) => {
    setBusyId(orderId);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_split_labels",
          orderId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Split labels failed.");
      if (data.orders) setOrders(data.orders);
      toast.success(
        `Created ${data.shipments?.length ?? 1} facility shipment label(s).`
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const handleQueueBuild = async (orderId: string) => {
    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "enqueue",
          kind: "GENERATE_FILES",
          orderId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Enqueue failed.");
      await refreshActiveJobCount();
      setJobQueueOpen(true);
      toast.info(`Queued background production build for ${orderId}.`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const handlePushTracking = async (
    orderId: string
  ): Promise<TrackingEmailDraft | null> => {
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "push_tracking",
          orderId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Push failed.");
      if (data.orders) setOrders(data.orders);
      toast.success(
        `Tracking pushed (${data.push.mode}) & order marked SHIPPED.`
      );
      return {
        to: data.push.emailDraft.to,
        subject: data.push.emailDraft.subject,
        body: data.push.emailDraft.body,
        trackingUrl: data.push.trackingUrl,
        mode: data.push.mode,
      };
    } catch (e) {
      toast.error(`Tracking Push Error: ${(e as Error).message}`);
      return null;
    }
  };

  const handleUploadOrderPrintFile = async (orderId: string, file: File) => {
    setBusyId(orderId);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("orderId", orderId);
      const res = await fetch("/api/upload-print", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Upload failed.");
      setOrders(data.orders ?? []);
      toast.success(
        `Uploaded ${data.print_file} and generated Receipt PDF for ${orderId}.`
      );
    } catch (e) {
      toast.error(`Upload Error: ${(e as Error).message}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateLabel = async (orderId: string) => {
    setBusyId(orderId);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_label",
          orderId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error);
      setOrders(data.orders ?? []);
      toast.success(
        `UPS 4x6 label created for ${orderId} (${data.label.tracking_number}).`
      );
    } catch (e) {
      toast.error(`Label Error: ${(e as Error).message}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateStage = async (orderId: string, stage: string) => {
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_stage",
          orderId,
          stage,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error);
      if (data.orders) setOrders(data.orders);
      toast.success(`Updated order stage to ${stage}.`);
    } catch (e) {
      toast.error(`Stage Update Error: ${(e as Error).message}`);
    }
  };

  const handleSaveDetails = async (
    orderId: string,
    details: {
      buyer_email: string;
      shipping_name: string;
      shipping_street1: string;
      shipping_city: string;
      shipping_state: string;
      shipping_zip: string;
      shipping_country: string;
      personalization_text: string;
      operator_notes: string;
      wood_revision?: string;
      wood_proof_status?: string;
      ship_by_date: string;
    }
  ) => {
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_details",
          orderId,
          ...details,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to save order details.");
      }
      if (data.orders) setOrders(data.orders);
      toast.success(`Saved shipping & operator notes for ${orderId}.`);
    } catch (e) {
      toast.error(`Save Error: ${(e as Error).message}`);
      throw e;
    }
  };

  const handleReprintOrder = async (orderId: string, reason: string) => {
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reprint_order",
          orderId,
          reason,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to create reprint order.");
      }
      if (data.orders) setOrders(data.orders);
      if (data.order?.id) setDrawerOrderId(data.order.id);
      toast.success(
        `Created reprint order #${data.order?.order_number ?? "RP"}.`
      );
    } catch (e) {
      toast.error(`Reprint Error: ${(e as Error).message}`);
    }
  };

  const handleBulkFulfill = async () => {
    const ids = Object.keys(selectedIds).filter((id) => selectedIds[id]);
    if (ids.length === 0) return;
    setBusyId("BULK");
    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "enqueue",
          kind: "BULK_FULFILL",
          orderIds: ids,
          generateFiles: true,
          createLabels: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to enqueue bulk fulfillment.");
      }
      setSelectedIds({});
      await refreshActiveJobCount();
      setJobQueueOpen(true);
      toast.info(
        `Queued background fulfillment for ${ids.length} selected order(s).`
      );
    } catch (e) {
      toast.error(`Bulk Fulfill Error: ${(e as Error).message}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkDownloadZip = async () => {
    const ids = Object.keys(selectedIds).filter((id) => selectedIds[id]);
    if (ids.length === 0) return;
    setBusyId("BULK_ZIP");
    try {
      const res = await fetch("/api/orders/bundle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderIds: ids }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to build ZIP bundle.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `podfinch-orders-bundle-${ids.length}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Downloaded ZIP bundle for ${ids.length} order(s).`);
    } catch (e) {
      toast.error(`ZIP Bundle Error: ${(e as Error).message}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncChannels = async () => {
    setBusyId("SYNC");
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync_channels" }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Sync failed.");
      if (data.orders) setOrders(data.orders);
      toast.info(
        `Sync completed (${data.source}): ${data.syncedCount} new orders imported.`
      );
    } catch (e) {
      toast.error(`Sync Error: ${(e as Error).message}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkUpdateStage = async (stage: string) => {
    const ids = Object.keys(selectedIds).filter((id) => selectedIds[id]);
    if (ids.length === 0) return;
    setBusyId("BULK");
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "bulk_update_stage",
          orderIds: ids,
          stage,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Bulk update failed.");
      setOrders(data.orders ?? []);
      setSelectedIds({});
      toast.success(`Updated ${ids.length} selected orders to ${stage}.`);
    } catch (e) {
      toast.error(`Bulk Update Error: ${(e as Error).message}`);
    } finally {
      setBusyId(null);
    }
  };

  const escapeCsvCell = (value: unknown): string => {
    const raw = String(value ?? "");
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  const handleExportCsv = (onlySelected = false) => {
    const list = onlySelected
      ? orders.filter((o) => selectedIds[o.id])
      : orders;
    const headers = [
      "OrderNumber",
      "Channel",
      "BuyerName",
      "ProductType",
      "Material",
      "ProdWidthIn",
      "ProdHeightIn",
      "TotalUSD",
      "Tracking",
      "Stage",
    ];
    const rows = list.map((o) =>
      [
        o.order_number,
        o.source_channel,
        o.buyer_name,
        o.product_type,
        MATERIAL_DISPLAY[o.material] ?? o.material,
        o.prod_w_in,
        o.prod_h_in,
        o.total_usd,
        o.tracking_number ?? "",
        o.stage,
      ]
        .map(escapeCsvCell)
        .join(",")
    );
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = onlySelected ? "podfinch-orders-selected.csv" : "podfinch-orders.csv";
    a.click();
    URL.revokeObjectURL(url);
    toast.info(`Exported ${list.length} order(s) to CSV.`);
  };

  const tabOrders = useMemo(() => {
    if (activeTab === "MARKETPLACE") {
      return orders.filter(
        (o) =>
          o.source_channel === "GOSHIPPO_ETSY" ||
          o.source_channel === "SHIPSTATION"
      );
    }
    return orders;
  }, [orders, activeTab]);

  const pillCounts = useMemo(
    () => ({
      ALL: tabOrders.length,
      ACTION_REQUIRED: tabOrders.filter(orderNeedsAttention).length,
      UNMATCHED_SKU: tabOrders.filter(
        (o) =>
          o.sku_match_status === "UNMATCHED" || o.sku_match_status === "SUGGESTED"
      ).length,
      ON_HOLD: tabOrders.filter((o) => o.stage === "NEW").length,
      IN_PRODUCTION: tabOrders.filter(
        (o) =>
          o.stage === "FILES_GENERATED" || o.stage === "UPLOADED_KAYRAPRINTS"
      ).length,
      READY: tabOrders.filter((o) => o.stage === "LABEL_CREATED").length,
      SHIPPED: tabOrders.filter((o) => o.stage === "SHIPPED").length,
      PENDING_PAYMENT: tabOrders.filter((o) => o.payment_status === "PENDING")
        .length,
    }),
    [tabOrders]
  );

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const nowSec = Math.floor(Date.now() / 1000);
    const cutoffSec =
      dateFilter === "7D"
        ? nowSec - 7 * 86400
        : dateFilter === "30D"
          ? nowSec - 30 * 86400
          : null;

    return tabOrders.filter((ord) => {
      if (cutoffSec !== null && ord.created_at < cutoffSec) return false;
      if (statusPill === "ACTION_REQUIRED" && !orderNeedsAttention(ord))
        return false;
      if (
        statusPill === "UNMATCHED_SKU" &&
        ord.sku_match_status !== "UNMATCHED" &&
        ord.sku_match_status !== "SUGGESTED"
      ) {
        return false;
      }
      if (statusPill === "ON_HOLD" && ord.stage !== "NEW") return false;
      if (
        statusPill === "IN_PRODUCTION" &&
        ord.stage !== "FILES_GENERATED" &&
        ord.stage !== "UPLOADED_KAYRAPRINTS"
      ) {
        return false;
      }
      if (statusPill === "READY" && ord.stage !== "LABEL_CREATED") return false;
      if (statusPill === "SHIPPED" && ord.stage !== "SHIPPED") return false;
      if (
        statusPill === "PENDING_PAYMENT" &&
        ord.payment_status !== "PENDING"
      ) {
        return false;
      }

      if (!q) return true;
      return (
        ord.order_number.toLowerCase().includes(q) ||
        ord.id.toLowerCase().includes(q) ||
        ord.buyer_name.toLowerCase().includes(q) ||
        ord.item_title.toLowerCase().includes(q) ||
        (ord.personalization_text ?? "").toLowerCase().includes(q)
      );
    });
  }, [tabOrders, statusPill, searchQuery, dateFilter]);

  const selectedCount = useMemo(
    () => filteredOrders.filter((o) => selectedIds[o.id]).length,
    [filteredOrders, selectedIds]
  );

  const drawerOrder = useMemo(
    () => orders.find((o) => o.id === drawerOrderId) ?? null,
    [orders, drawerOrderId]
  );

  if (loading) {
    return (
      <div className="py-16 text-center text-sm text-[#6a6a64]">
        Loading orders...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* 1. Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#1b1b19]">
            Orders Center
          </h1>
          <p className="mt-0.5 text-xs text-[#6a6a64]">
            Click any order row or &ldquo;Details&rdquo; to inspect QC metrics,
            upload print/cut files, download receipts, or edit shipping info.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setJobQueueOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-sm border border-[#dcd9ce] bg-white px-3.5 py-2 text-xs font-semibold text-[#1b1b19] hover:bg-[#faf9f6]"
          >
            <span>Job Queue</span>
            {activeJobCount > 0 && (
              <span className="rounded-full bg-sky-600 px-1.5 py-0.2 text-[10px] font-bold text-white">
                {activeJobCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={handleSyncChannels}
            disabled={busyId === "SYNC"}
            className="rounded-sm border border-[#dcd9ce] bg-white px-3.5 py-2 text-xs font-semibold text-[#1b1b19] hover:bg-[#faf9f6] disabled:opacity-50"
          >
            {busyId === "SYNC" ? "Syncing..." : "Sync Channels"}
          </button>
          <button
            type="button"
            onClick={() => setCsvImportOpen(true)}
            className="rounded-sm border border-[#dcd9ce] bg-white px-3.5 py-2 text-xs font-semibold text-[#1b1b19] hover:bg-[#faf9f6]"
          >
            Import CSV
          </button>
          <button
            type="button"
            onClick={() => handleExportCsv(false)}
            className="rounded-sm border border-[#dcd9ce] bg-white px-3.5 py-2 text-xs font-semibold text-[#1b1b19] hover:bg-[#faf9f6]"
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => setCreateOrderOpen(true)}
            className="rounded-sm bg-[#84e12e] px-4 py-2 text-xs font-bold text-[#1b1b19] hover:bg-[#74cc24] transition"
          >
            + Create Order
          </button>
        </div>
      </div>

      {/* 2. Channel Tabs */}
      <div className="flex items-center gap-6 border-b border-[#e5e3db] text-xs">
        {(
          [
            { id: "ALL_ORDERS", label: `All Orders (${orders.length})` },
            {
              id: "MARKETPLACE",
              label: "GoShippo & ShipStation Synced",
            },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              type="button"
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`pb-2.5 transition ${
                active
                  ? "border-b-2 border-[#232a1c] font-bold text-[#1b1b19]"
                  : "font-medium text-[#6a6a64] hover:text-[#1b1b19]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 3. Search + Live-Counted Status Filter Pills + Date Filter */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[240px]">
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
              placeholder="Search by order number, customer, product, or personalization"
              className="w-full rounded-sm border border-[#dcd9ce] bg-white py-2 pl-10 pr-4 text-xs text-[#1b1b19] placeholder:text-[#75746d] focus:border-[#232a1c] focus:outline-none"
            />
          </div>

          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="rounded-sm border border-[#dcd9ce] bg-white px-3 py-2 text-xs font-medium text-[#1b1b19]"
          >
            <option value="ANYTIME">Anytime</option>
            <option value="7D">Last 7 days</option>
            <option value="30D">Last 30 days</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "ALL", label: "All", count: pillCounts.ALL },
              {
                id: "ACTION_REQUIRED",
                label: "Needs Attention",
                count: pillCounts.ACTION_REQUIRED,
                warn: true,
              },
              {
                id: "UNMATCHED_SKU",
                label: "Unmatched SKU",
                count: pillCounts.UNMATCHED_SKU,
                warn: true,
              },
              { id: "ON_HOLD", label: "On Hold", count: pillCounts.ON_HOLD },
              {
                id: "IN_PRODUCTION",
                label: "In Production",
                count: pillCounts.IN_PRODUCTION,
              },
              { id: "READY", label: "Ready to Ship", count: pillCounts.READY },
              { id: "SHIPPED", label: "Shipped", count: pillCounts.SHIPPED },
              {
                id: "PENDING_PAYMENT",
                label: "Payment Pending",
                count: pillCounts.PENDING_PAYMENT,
              },
            ] as {
              id: StatusPill;
              label: string;
              count: number;
              warn?: boolean;
            }[]
          ).map((pill) => {
            const active = statusPill === pill.id;
            return (
              <button
                type="button"
                key={pill.id}
                onClick={() => setStatusPill(pill.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${
                  active
                    ? "bg-[#232a1c] text-white"
                    : pill.warn && pill.count > 0
                      ? "border border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100"
                      : "border border-[#dcd9ce] bg-white text-[#4a4943] hover:bg-[#ebe9e1]"
                }`}
              >
                <span>{pill.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                    active
                      ? "bg-white/20 text-white"
                      : "bg-[#ebe9e1] text-[#1b1b19]"
                  }`}
                >
                  {pill.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[#232a1c]/30 bg-[#ebe9e1] px-4 py-2 text-xs">
          <span className="font-bold text-[#1b1b19]">
            {selectedCount} order{selectedCount > 1 ? "s" : ""} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyId === "BULK"}
              onClick={handleBulkFulfill}
              className="rounded bg-[#84e12e] px-2.5 py-1 font-bold text-[#1b1b19] hover:bg-[#74cc24] disabled:opacity-50"
            >
              {busyId === "BULK" ? "Processing..." : "Build Files & Labels"}
            </button>
            <button
              type="button"
              disabled={busyId === "BULK_ZIP"}
              onClick={handleBulkDownloadZip}
              className="rounded bg-[#232a1c] px-2.5 py-1 font-semibold text-white hover:bg-[#2f3826] disabled:opacity-50"
            >
              {busyId === "BULK_ZIP" ? "Packing ZIP..." : "Download ZIP"}
            </button>
            <button
              type="button"
              onClick={() => handleExportCsv(true)}
              className="rounded border border-[#dcd9ce] bg-white px-2.5 py-1 font-semibold text-[#1b1b19] hover:bg-[#faf9f6]"
            >
              Export Selected CSV
            </button>
            <button
              type="button"
              disabled={busyId === "BULK"}
              onClick={() => handleBulkUpdateStage("LABEL_CREATED")}
              className="rounded border border-[#dcd9ce] bg-white px-2.5 py-1 font-semibold text-[#1b1b19] hover:bg-[#faf9f6] disabled:opacity-50"
            >
              Mark Ready to Ship
            </button>
            <button
              type="button"
              disabled={busyId === "BULK"}
              onClick={() => handleBulkUpdateStage("SHIPPED")}
              className="rounded bg-emerald-700 px-2.5 py-1 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              Mark Shipped
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds({})}
              className="px-2 py-1 font-semibold text-[#6a6a64] hover:text-[#1b1b19]"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* 4. Decluttered Orders Table */}
      <div className="overflow-x-auto rounded-md border border-[#e2e0d8] bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[#e5e3db] bg-[#faf9f6] text-[11px] font-bold text-[#1b1b19]">
              <th className="w-8 px-3 py-3">
                <input
                  type="checkbox"
                  aria-label="Select all visible orders"
                  checked={
                    filteredOrders.length > 0 &&
                    filteredOrders.every((o) => selectedIds[o.id])
                  }
                  onChange={(e) => {
                    const checked = e.target.checked;
                    const next: Record<string, boolean> = {};
                    if (checked) {
                      for (const o of filteredOrders) next[o.id] = true;
                    }
                    setSelectedIds(next);
                  }}
                />
              </th>
              <th className="px-3 py-3">Order &amp; Product</th>
              <th className="px-3 py-3">Fulfillment Pipeline</th>
              <th className="px-3 py-3">Customer</th>
              <th className="px-3 py-3">Total</th>
              <th className="px-3 py-3">Status</th>
              <th className="px-3 py-3 text-right">Actions</th>
            </tr>
          </thead>

          <tbody>
            {filteredOrders.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-14 text-center text-xs text-[#6a6a64]">
                  No orders matched your current filters.{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setStatusPill("ALL");
                      setSearchQuery("");
                      setDateFilter("ANYTIME");
                    }}
                    className="font-bold text-[#232a1c] underline"
                  >
                    Reset filters
                  </button>
                </td>
              </tr>
            ) : (
              filteredOrders.map((ord) => {
                const isHighlighted = highlightId === ord.id;
                const qc = safeParseJson(ord.qc_summary_json);
                const matLabel = MATERIAL_DISPLAY[ord.material] ?? ord.material;
                const isBusy = busyId === ord.id;
                const missingFiles = !ord.print_file || !ord.receipt_file;
                const missingLabel = !ord.label_file;

                return (
                  <tr
                    key={ord.id}
                    onClick={() => setDrawerOrderId(ord.id)}
                    className={`cursor-pointer border-b border-[#ebe9e1] align-middle transition ${
                      isHighlighted
                        ? "bg-emerald-50/70"
                        : "hover:bg-[#faf9f6]"
                    }`}
                  >
                    <td
                      className="px-3 py-3.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Select order ${ord.order_number}`}
                        checked={Boolean(selectedIds[ord.id])}
                        onChange={(e) =>
                          setSelectedIds((prev) => ({
                            ...prev,
                            [ord.id]: e.target.checked,
                          }))
                        }
                      />
                    </td>

                    {/* Order & Product */}
                    <td className="px-3 py-3.5 max-w-[290px]">
                      <div className="flex items-center gap-3">
                        {ord.preview_file ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={`/api/files/${encodeURIComponent(ord.preview_file)}`}
                            alt={ord.item_title}
                            className="h-11 w-11 shrink-0 rounded border border-[#dcd9ce] object-cover bg-[#f5f5f2]"
                          />
                        ) : (
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded border border-dashed border-[#dcd9ce] bg-[#faf9f6] text-[10px] font-bold text-[#6a6a64]">
                            No Img
                          </div>
                        )}
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-extrabold text-[#1b1b19]">
                              #{ord.order_number}
                            </span>
                            <span className="rounded bg-[#ebe9e1] px-1.5 py-0.5 text-[10px] font-semibold text-[#232a1c]">
                              {ord.source_channel}
                            </span>
                            {(ord.item_count ?? 1) > 1 && (
                              <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                MULTI-ITEM ({ord.item_count})
                              </span>
                            )}
                            {(ord.sku_match_status === "UNMATCHED" ||
                              ord.sku_match_status === "SUGGESTED") && (
                              <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-900">
                                {ord.sku_match_status} SKU
                              </span>
                            )}
                          </div>
                          <div className="font-semibold text-[#1b1b19] line-clamp-1">
                            {ord.item_title}
                          </div>
                          <div className="text-[11px] text-[#6a6a64]">
                            {matLabel} &middot;{" "}
                            <strong className="text-[#1b1b19]">
                              {ord.is_sample === 1
                                ? 'Sample 20"x15"'
                                : `${ord.prod_w_in}"W x ${ord.prod_h_in}"H`}
                            </strong>
                            {ord.personalization_text
                              ? ` · "${ord.personalization_text}"`
                              : ""}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* 3-Step Pipeline */}
                    <td className="px-3 py-3.5 space-y-1">
                      <div className="flex flex-wrap items-center gap-1 text-[10px] font-bold">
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
                              : "bg-stone-100 text-[#6a6a64]"
                          }`}
                        >
                          Label {ord.label_file ? "✓" : "•"}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#6a6a64]">
                        {qc && Array.isArray(qc.actual_px)
                          ? `${qc.actual_px[0]}x${qc.actual_px[1]} px · ${String(qc.target_ppi ?? 150)} PPI`
                          : `Ship by ${ord.ship_by_date}`}
                      </div>
                    </td>

                    {/* Customer */}
                    <td className="px-3 py-3.5">
                      <div className="font-semibold text-[#1b1b19]">
                        {ord.buyer_name}
                      </div>
                      <div className="text-[11px] text-[#6a6a64]">
                        {ord.shipping_city}, {ord.shipping_state}{" "}
                        {ord.shipping_zip}
                      </div>
                    </td>

                    {/* Total */}
                    <td className="px-3 py-3.5 whitespace-nowrap">
                      <div className="font-bold text-[#1b1b19]">
                        ${ord.total_usd.toFixed(2)}
                      </div>
                      <div
                        className={`text-[10px] font-bold ${
                          ord.payment_status === "PAID"
                            ? "text-emerald-800"
                            : "text-amber-800"
                        }`}
                      >
                        {ord.payment_status}
                      </div>
                    </td>

                    {/* Status */}
                    <td
                      className="px-3 py-3.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <select
                        value={ord.stage}
                        onChange={(e) =>
                          handleUpdateStage(ord.id, e.target.value)
                        }
                        className="w-[140px] rounded border border-[#dcd9ce] bg-white px-2 py-1 text-[11px] font-semibold text-[#1b1b19]"
                      >
                        <option value="NEW">On hold (New)</option>
                        <option value="FILES_GENERATED">In production</option>
                        <option value="UPLOADED_KAYRAPRINTS">
                          Sent to KayraPrints
                        </option>
                        <option value="LABEL_CREATED">Ready to ship</option>
                        <option value="SHIPPED">Shipped</option>
                      </select>
                    </td>

                    {/* Smart Primary CTA + Details Drawer Trigger */}
                    <td
                      className="px-3 py-3.5 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1.5">
                        {missingFiles ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleGenerateFiles(ord.id, false)}
                            className="rounded bg-[#232a1c] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#2f3826] disabled:opacity-50"
                          >
                            {isBusy ? "Building..." : "Build Files"}
                          </button>
                        ) : missingLabel ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleCreateLabel(ord.id)}
                            className="rounded bg-[#84e12e] px-2.5 py-1.5 text-[11px] font-bold text-[#1b1b19] hover:bg-[#74cc24] disabled:opacity-50"
                          >
                            {isBusy ? "Creating..." : "Create Label"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewTitle(
                                `KayraPrints Receipt #${ord.order_number}`
                              );
                              setPreviewPdfUrl(
                                `/api/files/${encodeURIComponent(ord.receipt_file!)}`
                              );
                            }}
                            className="rounded border border-[#232a1c] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#232a1c] hover:bg-[#f5f5f2]"
                          >
                            Receipt PDF
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setDrawerOrderId(ord.id)}
                          className="rounded border border-[#dcd9ce] bg-[#faf9f6] px-2.5 py-1.5 text-[11px] font-semibold text-[#1b1b19] hover:bg-[#ebe9e1]"
                        >
                          Details
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Slide-Over Order Detail Drawer */}
      <OrderDetailDrawer
        order={drawerOrder}
        busy={busyId === drawerOrder?.id}
        products={products}
        variants={variants}
        onClose={() => setDrawerOrderId(null)}
        onGenerateFiles={handleGenerateFiles}
        onQueueBuild={handleQueueBuild}
        onUploadFile={handleUploadOrderPrintFile}
        onCreateLabel={handleCreateLabel}
        onCreateSplitLabels={handleCreateSplitLabels}
        onLinkOrderItem={handleLinkOrderItem}
        onPushTracking={handlePushTracking}
        onUpdateStage={handleUpdateStage}
        onSaveDetails={handleSaveDetails}
        onReprintOrder={handleReprintOrder}
        onPreviewPdf={(title, url) => {
          setPreviewTitle(title);
          setPreviewPdfUrl(url);
        }}
      />

      {/* Background Job Queue Drawer */}
      <JobQueueDrawer
        open={jobQueueOpen}
        onClose={() => {
          setJobQueueOpen(false);
          refreshActiveJobCount();
          loadOrders();
        }}
        onJobsChanged={() => {
          refreshActiveJobCount();
          loadOrders();
        }}
      />

      {/* CSV Import Modal */}
      <CsvImportModal
        open={csvImportOpen}
        onClose={() => setCsvImportOpen(false)}
        onImported={(nextOrders) => setOrders(nextOrders)}
      />

      {/* Inline PDF Preview Modal */}
      {previewPdfUrl && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 p-4"
          onClick={() => setPreviewPdfUrl(null)}
        >
          <div
            className="flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#e5e3db] px-5 py-3.5">
              <div className="font-bold text-[#1b1b19] text-sm">
                {previewTitle}
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={`${previewPdfUrl}?download=1`}
                  className="rounded bg-[#232a1c] px-3 py-1.5 text-xs font-bold text-white"
                >
                  Download PDF
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewPdfUrl(null)}
                  className="rounded border border-[#dcd9ce] bg-[#f5f5f2] px-3 py-1.5 text-xs font-bold text-[#1b1b19] hover:bg-[#ebe9e1]"
                >
                  Close
                </button>
              </div>
            </div>
            <iframe
              src={previewPdfUrl}
              title={previewTitle}
              className="h-full w-full flex-1 bg-[#f5f5f2]"
            />
          </div>
        </div>
      )}

      {/* Create Order Modal */}
      <ProductStudioModal
        open={createOrderOpen}
        onClose={() => setCreateOrderOpen(false)}
        products={products}
        initialProduct={products[0] ?? null}
        pricingConfig={pricingConfig}
        onOrderCreated={(newId) => {
          loadOrders();
          setDrawerOrderId(newId);
        }}
      />
    </div>
  );
}

export default function OrdersPage() {
  return (
    <Suspense
      fallback={
        <div className="py-16 text-center text-sm text-[#6a6a64]">
          Loading orders...
        </div>
      }
    >
      <OrdersCenterContent />
    </Suspense>
  );
}
