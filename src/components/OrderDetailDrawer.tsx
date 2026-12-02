"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type {
  CatalogVariantRecord,
  OrderItemRecord,
  OrderRecord,
  ProductRecord,
} from "@/lib/db";

const MATERIAL_DISPLAY: Record<string, string> = {
  traditional_nonwoven: "Traditional Textile",
  "3m_vinyl": "3M Smooth Vinyl",
  textured_peel_stick: "Peel & Stick Canvas",
  mdf_6mm: "6mm Wood Wall Decor",
  vinyl_sticker: "Custom Vinyl Sticker",
  archival_poster: "Fine Art Poster",
};

function safeParseQc(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export interface TrackingEmailDraft {
  to: string;
  subject: string;
  body: string;
  trackingUrl: string;
  mode: string;
}

export interface OrderDetailDrawerProps {
  order: OrderRecord | null;
  busy: boolean;
  products?: ProductRecord[];
  variants?: CatalogVariantRecord[];
  onClose: () => void;
  onGenerateFiles: (
    orderId: string,
    fullRes?: boolean,
    renderNameBanner?: boolean
  ) => Promise<void>;
  onQueueBuild: (orderId: string) => Promise<void>;
  onUploadFile: (orderId: string, file: File) => Promise<void>;
  onCreateLabel: (orderId: string) => Promise<void>;
  onCreateSplitLabels?: (orderId: string) => Promise<void>;
  onLinkOrderItem?: (params: {
    orderId: string;
    itemId: string;
    productId: string;
    variantSku?: string;
    rememberMapping: boolean;
  }) => Promise<void>;
  onPushTracking: (orderId: string) => Promise<TrackingEmailDraft | null>;
  onUpdateStage: (orderId: string, stage: string) => Promise<void>;
  onSaveDetails: (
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
  ) => Promise<void>;
  onReprintOrder: (orderId: string, reason: string) => Promise<void>;
  onPreviewPdf: (title: string, url: string) => void;
}

export function OrderDetailDrawer({
  order,
  busy,
  products = [],
  variants = [],
  onClose,
  onGenerateFiles,
  onQueueBuild,
  onUploadFile,
  onCreateLabel,
  onCreateSplitLabels,
  onLinkOrderItem,
  onPushTracking,
  onUpdateStage,
  onSaveDetails,
  onReprintOrder,
  onPreviewPdf,
}: OrderDetailDrawerProps) {
  const [dragActive, setDragActive] = useState(false);
  const [savingDetails, setSavingDetails] = useState(false);
  const [reprintOpen, setReprintOpen] = useState(false);
  const [reprintReason, setReprintReason] = useState("");
  const [creatingReprint, setCreatingReprint] = useState(false);
  const [pushingTracking, setPushingTracking] = useState(false);
  const [emailDraft, setEmailDraft] = useState<TrackingEmailDraft | null>(null);
  const [copiedDraft, setCopiedDraft] = useState(false);

  const [linkingItemId, setLinkingItemId] = useState<string | null>(null);
  const [linkProductId, setLinkProductId] = useState<string>("");
  const [linkVariantSku, setLinkVariantSku] = useState<string>("");
  const [rememberMap, setRememberMap] = useState<boolean>(true);
  const [linkingBusy, setLinkingBusy] = useState<boolean>(false);

  const [shippingName, setShippingName] = useState("");
  const [buyerEmail, setBuyerEmail] = useState("");
  const [street1, setStreet1] = useState("");
  const [city, setCity] = useState("");
  const [stateCode, setStateCode] = useState("");
  const [zip, setZip] = useState("");
  const [country, setCountry] = useState("US");
  const [personalization, setPersonalization] = useState("");
  const [operatorNotes, setOperatorNotes] = useState("");
  const [woodRevision, setWoodRevision] = useState("Rev01");
  const [woodProofStatus, setWoodProofStatus] = useState<
    "NOT_REQUIRED" | "DRAFT" | "APPROVED"
  >("NOT_REQUIRED");
  const [shipByDate, setShipByDate] = useState("");

  useEffect(() => {
    if (!order) return;
    setShippingName(order.shipping_name || order.buyer_name);
    setBuyerEmail(order.buyer_email || "");
    setStreet1(order.shipping_street1 || "");
    setCity(order.shipping_city || "");
    setStateCode(order.shipping_state || "");
    setZip(order.shipping_zip || "");
    setCountry(order.shipping_country || "US");
    setPersonalization(order.personalization_text || "");
    setOperatorNotes(order.operator_notes || "");
    setWoodRevision(order.wood_revision || "Rev01");
    setWoodProofStatus(order.wood_proof_status || "NOT_REQUIRED");
    setShipByDate(order.ship_by_date || "");
    setReprintOpen(false);
    setReprintReason("");
    setEmailDraft(null);
    setCopiedDraft(false);
  }, [order]);

  useEffect(() => {
    if (!order) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [order, onClose]);

  const qc = useMemo(
    () => (order ? safeParseQc(order.qc_summary_json) : null),
    [order]
  );

  if (!order) return null;

  const matLabel = MATERIAL_DISPLAY[order.material] ?? order.material;
  const orderItems: OrderItemRecord[] = order.items ?? [];
  const hasUnmatchedItems =
    orderItems.some(
      (i) =>
        i.sku_match_status === "UNMATCHED" ||
        i.sku_match_status === "SUGGESTED" ||
        !i.product_id
    ) ||
    order.sku_match_status === "UNMATCHED" ||
    order.sku_match_status === "SUGGESTED";
  const distinctFacilities = Array.from(
    new Set(orderItems.map((i) => i.facility).filter(Boolean))
  );
  const shipments = order.shipments ?? [];

  const startLinkItem = (item: OrderItemRecord) => {
    setLinkingItemId(item.id);
    setLinkProductId(item.product_id || products[0]?.id || "");
    setLinkVariantSku(item.variant_sku || "");
    setRememberMap(true);
  };

  const handleConfirmLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onLinkOrderItem || !linkingItemId || !linkProductId) return;
    setLinkingBusy(true);
    try {
      await onLinkOrderItem({
        orderId: order.id,
        itemId: linkingItemId,
        productId: linkProductId,
        variantSku: linkVariantSku || undefined,
        rememberMapping: rememberMap,
      });
      setLinkingItemId(null);
    } finally {
      setLinkingBusy(false);
    }
  };
  const printDone = Boolean(order.print_file);
  const receiptDone = Boolean(order.receipt_file);
  const labelDone = Boolean(order.label_file);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onUploadFile(order.id, file);
    }
  };

  const handleDetailsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDetails(true);
    try {
      await onSaveDetails(order.id, {
        buyer_email: buyerEmail,
        shipping_name: shippingName,
        shipping_street1: street1,
        shipping_city: city,
        shipping_state: stateCode,
        shipping_zip: zip,
        shipping_country: country,
        personalization_text: personalization,
        operator_notes: operatorNotes,
        wood_revision: woodRevision,
        wood_proof_status: woodProofStatus,
        ship_by_date: shipByDate,
      });
    } finally {
      setSavingDetails(false);
    }
  };

  const handleBumpRevision = async () => {
    const numMatch = woodRevision.match(/(\d+)$/);
    const nextNum = numMatch ? parseInt(numMatch[1], 10) + 1 : 2;
    const nextRev = `Rev${String(nextNum).padStart(2, "0")}`;
    setWoodRevision(nextRev);
    setSavingDetails(true);
    try {
      await onSaveDetails(order.id, {
        buyer_email: buyerEmail,
        shipping_name: shippingName,
        shipping_street1: street1,
        shipping_city: city,
        shipping_state: stateCode,
        shipping_zip: zip,
        shipping_country: country,
        personalization_text: personalization,
        operator_notes: operatorNotes,
        wood_revision: nextRev,
        wood_proof_status: woodProofStatus,
        ship_by_date: shipByDate,
      });
    } finally {
      setSavingDetails(false);
    }
  };

  const handlePushTrackingClick = async () => {
    setPushingTracking(true);
    try {
      const draft = await onPushTracking(order.id);
      if (draft) {
        setEmailDraft(draft);
        setCopiedDraft(false);
      }
    } finally {
      setPushingTracking(false);
    }
  };

  const handleConfirmReprint = async () => {
    setCreatingReprint(true);
    try {
      await onReprintOrder(order.id, reprintReason);
      setReprintOpen(false);
      setReprintReason("");
    } finally {
      setCreatingReprint(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/55 animate-[fadeIn_0.15s_ease-out]"
      onClick={onClose}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl border-l border-[#dcd9ce]"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e3db] bg-[#faf9f6] px-5 py-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-extrabold text-[#1b1b19]">
                Order #{order.order_number}
              </h2>
              <span className="rounded bg-[#ebe9e1] px-2 py-0.5 text-[10px] font-bold text-[#232a1c]">
                {order.source_channel}
              </span>
              <span
                className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                  order.payment_status === "PAID"
                    ? "bg-emerald-100 text-emerald-900"
                    : "bg-amber-100 text-amber-900"
                }`}
              >
                {order.payment_status}
              </span>
            </div>
            <div className="text-xs text-[#6a6a64] truncate">
              {order.item_title}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={order.stage}
              onChange={(e) => onUpdateStage(order.id, e.target.value)}
              className="rounded border border-[#dcd9ce] bg-white px-2 py-1 text-xs font-semibold text-[#1b1b19]"
            >
              <option value="NEW">On hold (New)</option>
              <option value="FILES_GENERATED">In production (Files Ready)</option>
              <option value="UPLOADED_KAYRAPRINTS">
                In production (KayraPrints)
              </option>
              <option value="LABEL_CREATED">Ready to ship (Label Ready)</option>
              <option value="SHIPPED">On the way (Shipped)</option>
            </select>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close order details"
              className="flex h-8 w-8 items-center justify-center rounded border border-[#dcd9ce] bg-white text-sm font-bold text-[#4a4943] hover:bg-[#ebe9e1]"
            >
              &#10005;
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {/* 3-Step Fulfillment Pipeline */}
          <section className="rounded-md border border-[#dcd9ce] bg-[#f5f5f2] p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#1b1b19]">
                Fulfillment Pipeline
              </span>
              <span className="text-[11px] font-semibold text-[#6a6a64]">
                Total: ${order.total_usd.toFixed(2)} &middot; Qty{" "}
                {order.quantity}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div
                className={`rounded border p-2 ${
                  printDone
                    ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                    : "border-amber-300 bg-amber-50 text-amber-950"
                }`}
              >
                <div className="text-[10px] font-bold uppercase">
                  1. Print / Cut
                </div>
                <div className="mt-0.5 font-semibold">
                  {printDone ? "Ready ✓" : "Missing"}
                </div>
              </div>
              <div
                className={`rounded border p-2 ${
                  receiptDone
                    ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                    : "border-amber-300 bg-amber-50 text-amber-950"
                }`}
              >
                <div className="text-[10px] font-bold uppercase">
                  2. Receipt PDF
                </div>
                <div className="mt-0.5 font-semibold">
                  {receiptDone ? "Ready ✓" : "Missing"}
                </div>
              </div>
              <div
                className={`rounded border p-2 ${
                  labelDone
                    ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                    : "border-amber-300 bg-amber-50 text-amber-950"
                }`}
              >
                <div className="text-[10px] font-bold uppercase">
                  3. UPS 4&times;6
                </div>
                <div className="mt-0.5 font-semibold">
                  {labelDone ? "Ready ✓" : "Not created"}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || hasUnmatchedItems}
                title={
                  hasUnmatchedItems
                    ? "Confirm or link all unmatched SKU items first"
                    : "Build print & receipt files"
                }
                onClick={() => onGenerateFiles(order.id, false)}
                className="rounded bg-[#232a1c] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#2f3826] disabled:opacity-50"
              >
                {busy
                  ? "Processing..."
                  : hasUnmatchedItems
                    ? "Locked (Link SKU First)"
                    : printDone
                      ? "Rebuild Standard Bundle"
                      : "Quick Build Print + Receipt"}
              </button>
              <button
                type="button"
                disabled={busy || hasUnmatchedItems}
                onClick={() => onGenerateFiles(order.id, true)}
                className="rounded border border-[#dcd9ce] bg-white px-3 py-1.5 text-[11px] font-bold text-[#1b1b19] hover:bg-[#ebe9e1] disabled:opacity-50"
              >
                Full-Res Build
              </button>
              <button
                type="button"
                disabled={busy || hasUnmatchedItems}
                onClick={() => onQueueBuild(order.id)}
                className="rounded border border-[#232a1c] bg-white px-3 py-1.5 text-[11px] font-bold text-[#232a1c] hover:bg-[#ebe9e1] disabled:opacity-50"
              >
                Queue Background Build
              </button>
              <Link
                href={`/production?orderId=${encodeURIComponent(order.id)}`}
                className="rounded border border-[#dcd9ce] bg-white px-3 py-1.5 text-[11px] font-bold text-[#1b1b19] hover:bg-[#ebe9e1]"
              >
                Open in Studio
              </Link>
              {!labelDone && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onCreateLabel(order.id)}
                  className="rounded bg-[#84e12e] px-3 py-1.5 text-[11px] font-bold text-[#1b1b19] hover:bg-[#74cc24] disabled:opacity-50"
                >
                  Create UPS Label
                </button>
              )}
              {distinctFacilities.length > 1 && onCreateSplitLabels && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onCreateSplitLabels(order.id)}
                  className="rounded border border-amber-400 bg-amber-100 px-3 py-1.5 text-[11px] font-bold text-amber-950 hover:bg-amber-200 disabled:opacity-50"
                >
                  Create Split Labels ({distinctFacilities.length} Facilities)
                </button>
              )}
              {labelDone && (
                <button
                  type="button"
                  disabled={pushingTracking}
                  onClick={handlePushTrackingClick}
                  className="rounded bg-emerald-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {pushingTracking
                    ? "Pushing..."
                    : order.tracking_push_status
                      ? "Re-Push Tracking & Email"
                      : "Push Tracking & Mark Shipped"}
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => setReprintOpen((v) => !v)}
                className="rounded border border-[#dcd9ce] bg-white px-3 py-1.5 text-[11px] font-bold text-[#1b1b19] hover:bg-[#ebe9e1]"
              >
                Create Reprint Order
              </button>
            </div>

            {order.product_type === "WOOD_SIGN" && (
              <div className="rounded border border-[#dcd9ce] bg-white p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-[#1b1b19]">
                    Wood Sign Revision &amp; Proof ({woodRevision})
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={woodProofStatus}
                      onChange={(e) =>
                        setWoodProofStatus(
                          e.target.value as
                            | "NOT_REQUIRED"
                            | "DRAFT"
                            | "APPROVED"
                        )
                      }
                      className="rounded border border-[#dcd9ce] bg-[#faf9f6] px-2 py-0.5 text-[11px] font-semibold"
                    >
                      <option value="NOT_REQUIRED">Proof: Not Required</option>
                      <option value="DRAFT">Proof: Draft</option>
                      <option value="APPROVED">Proof: Approved</option>
                    </select>
                    <button
                      type="button"
                      disabled={savingDetails}
                      onClick={handleBumpRevision}
                      className="rounded border border-[#dcd9ce] bg-[#f5f5f2] px-2 py-0.5 text-[11px] font-bold text-[#1b1b19] hover:bg-[#ebe9e1]"
                    >
                      + Bump Revision
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6a6a64]">
                  <span>
                    Name: <strong className="text-[#1b1b19]">{personalization || "MARLEY"}</strong>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onGenerateFiles(order.id, false, true)}
                    className="rounded bg-[#232a1c] px-2.5 py-1 text-[10px] font-bold text-white hover:bg-[#2f3826] disabled:opacity-50"
                  >
                    Build {woodRevision} with Name Banner
                  </button>
                </div>
              </div>
            )}

            {reprintOpen && (
              <div className="flex flex-wrap items-center gap-2 rounded border border-amber-200 bg-amber-50 p-2.5">
                <input
                  type="text"
                  value={reprintReason}
                  onChange={(e) => setReprintReason(e.target.value)}
                  placeholder="Reprint reason (e.g., damaged tube, color mismatch)"
                  className="flex-1 min-w-[180px] rounded border border-[#dcd9ce] bg-white px-2.5 py-1 text-[11px]"
                />
                <button
                  type="button"
                  disabled={creatingReprint}
                  onClick={handleConfirmReprint}
                  className="rounded bg-[#232a1c] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#2f3826] disabled:opacity-50"
                >
                  {creatingReprint ? "Cloning..." : "Confirm Reprint ($0)"}
                </button>
              </div>
            )}
          </section>

          {/* Order Items & SKU Matching */}
          {orderItems.length > 0 && (
            <section className="rounded-md border border-[#dcd9ce] bg-white p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#1b1b19]">
                  Order Items ({orderItems.length})
                </span>
                {hasUnmatchedItems ? (
                  <span className="rounded bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-900">
                    SKU Link Required — Production Locked
                  </span>
                ) : (
                  <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                    All Items Matched ✓
                  </span>
                )}
              </div>

              <div className="space-y-2">
                {orderItems.map((it) => {
                  const needsLink =
                    it.sku_match_status === "UNMATCHED" ||
                    it.sku_match_status === "SUGGESTED" ||
                    !it.product_id;
                  const linkedProd = products.find(
                    (p) => p.id === it.product_id
                  );

                  return (
                    <div
                      key={it.id}
                      className={`rounded border p-2.5 text-[11px] space-y-1.5 ${
                        needsLink
                          ? "border-red-300 bg-red-50/50"
                          : "border-[#ebe9e1] bg-[#faf9f6]"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-[#1b1b19]">
                          Item #{it.item_index}: {it.item_title}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              needsLink
                                ? "bg-red-100 text-red-900"
                                : "bg-emerald-100 text-emerald-900"
                            }`}
                          >
                            {it.sku_match_status}
                          </span>
                          <span className="rounded bg-stone-200 px-1.5 py-0.5 text-[10px] font-bold text-[#1b1b19]">
                            {it.facility === "TURKEY_MDF"
                              ? "Turkey MDF"
                              : "Houston US"}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[#4a4943]">
                        <span>
                          Qty: <strong>{it.quantity}</strong> &middot;{" "}
                          {it.prod_w_in}&quot;W &times; {it.prod_h_in}&quot;H
                        </span>
                        <span>
                          Ordered SKU:{" "}
                          <strong className="font-mono">
                            {it.ordered_sku || "(none)"}
                          </strong>
                        </span>
                        {it.variant_sku && (
                          <span>
                            Variant:{" "}
                            <strong className="font-mono">
                              {it.variant_sku}
                            </strong>
                          </span>
                        )}
                        {it.external_listing_id && (
                          <span>
                            Listing #{it.external_listing_id}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[#6a6a64]">
                          Design:{" "}
                          <strong className="text-[#1b1b19]">
                            {linkedProd?.title || it.product_id || "Unlinked"}
                          </strong>
                        </span>
                        <div className="flex items-center gap-2">
                          {it.print_file && (
                            <a
                              href={`/api/files/${encodeURIComponent(it.print_file)}?download=1`}
                              className="rounded border border-[#dcd9ce] bg-white px-2 py-0.5 text-[10px] font-bold text-[#1b1b19] hover:bg-[#ebe9e1]"
                            >
                              Download Print File
                            </a>
                          )}
                          {onLinkOrderItem && (
                            <button
                              type="button"
                              onClick={() => startLinkItem(it)}
                              className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                                needsLink
                                  ? "bg-[#232a1c] text-white"
                                  : "border border-[#dcd9ce] bg-white text-[#1b1b19]"
                              }`}
                            >
                              {needsLink ? "Link Variant & Artwork" : "Relink"}
                            </button>
                          )}
                        </div>
                      </div>

                      {linkingItemId === it.id && (
                        <form
                          onSubmit={handleConfirmLink}
                          className="mt-2 space-y-2 rounded border border-[#232a1c] bg-white p-2.5"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold text-[#1b1b19]">
                                Catalog Artwork Design *
                              </label>
                              <select
                                required
                                value={linkProductId}
                                onChange={(e) => setLinkProductId(e.target.value)}
                                className="mt-0.5 w-full rounded border border-[#dcd9ce] bg-white px-2 py-1 text-[11px]"
                              >
                                <option value="">-- Select Design --</option>
                                {products.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.title} ({p.sku || p.slug})
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-[#1b1b19]">
                                Base Variant SKU (Size / Cost)
                              </label>
                              <select
                                value={linkVariantSku}
                                onChange={(e) => setLinkVariantSku(e.target.value)}
                                className="mt-0.5 w-full rounded border border-[#dcd9ce] bg-white px-2 py-1 text-[11px] font-mono"
                              >
                                <option value="">-- Keep Order Size --</option>
                                {variants.map((v) => (
                                  <option key={v.id} value={v.sku}>
                                    {v.sku} · {v.size_label} ({v.cost_currency} {v.unit_cost})
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <label className="flex items-center gap-1.5 text-[11px] text-[#4a4943]">
                            <input
                              type="checkbox"
                              checked={rememberMap}
                              onChange={(e) => setRememberMap(e.target.checked)}
                            />
                            Remember this SKU / Etsy listing for future orders
                          </label>

                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setLinkingItemId(null)}
                              className="rounded border border-[#dcd9ce] px-2.5 py-1 text-[10px] font-bold"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={linkingBusy}
                              className="rounded bg-[#84e12e] px-3 py-1 text-[10px] font-bold text-[#1b1b19]"
                            >
                              {linkingBusy
                                ? "Linking..."
                                : "Confirm Link & Unlock Production"}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Artwork Preview & Technical QC Card */}
          <section className="rounded-md border border-[#dcd9ce] bg-white p-3.5 space-y-3">
            <div className="font-bold text-[#1b1b19]">
              Artwork Preview &amp; Technical QC
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-3 items-start">
              <div className="aspect-square w-full overflow-hidden rounded border border-[#dcd9ce] bg-[#f5f5f2] flex items-center justify-center">
                {order.preview_file ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/files/${encodeURIComponent(order.preview_file)}`}
                    alt={order.item_title}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <span className="text-[11px] text-[#6a6a64]">No preview</span>
                )}
              </div>

              <div className="space-y-1.5 text-[11px] text-[#4a4943]">
                <div>
                  <span className="text-[#6a6a64]">Material:</span>{" "}
                  <strong className="text-[#1b1b19]">{matLabel}</strong>
                </div>
                <div>
                  <span className="text-[#6a6a64]">Production Size:</span>{" "}
                  <strong className="text-[#1b1b19]">
                    {order.is_sample === 1
                      ? 'Sample 20" x 15"'
                      : `${order.prod_w_in}"W x ${order.prod_h_in}"H`}
                  </strong>
                  {order.customer_w_in !== order.prod_w_in &&
                    order.is_sample !== 1 && (
                      <span className="ml-1 text-[#6a6a64]">
                        (Wall: {order.customer_w_in}&quot; &times;{" "}
                        {order.customer_h_in}&quot; &rarr; {order.rolls_count}{" "}
                        panels)
                      </span>
                    )}
                </div>

                {qc ? (
                  <div className="mt-2 grid grid-cols-2 gap-1.5 rounded border border-[#ebe9e1] bg-[#faf9f6] p-2">
                    {Array.isArray(qc.actual_px) && (
                      <div>
                        <span className="text-[#6a6a64]">Pixels:</span>{" "}
                        <strong className="text-[#1b1b19]">
                          {qc.actual_px[0]}&times;{qc.actual_px[1]}
                        </strong>
                      </div>
                    )}
                    {qc.target_ppi !== undefined && (
                      <div>
                        <span className="text-[#6a6a64]">Target PPI:</span>{" "}
                        <strong className="text-[#1b1b19]">
                          {String(qc.target_ppi)}
                        </strong>
                      </div>
                    )}
                    {qc.file_size_mb !== undefined && (
                      <div>
                        <span className="text-[#6a6a64]">File Size:</span>{" "}
                        <strong className="text-[#1b1b19]">
                          {String(qc.file_size_mb)} MB
                        </strong>
                      </div>
                    )}
                    {qc.node_count !== undefined && (
                      <div>
                        <span className="text-[#6a6a64]">Cut Nodes:</span>{" "}
                        <strong className="text-[#1b1b19]">
                          {String(qc.node_count)}
                        </strong>
                      </div>
                    )}
                    {qc.outer_bleed_mm !== undefined && (
                      <div>
                        <span className="text-[#6a6a64]">Outer Bleed:</span>{" "}
                        <strong className="text-[#1b1b19]">
                          {String(qc.outer_bleed_mm)} mm
                        </strong>
                      </div>
                    )}
                    {Boolean(qc.has_cut_contour) && (
                      <div className="col-span-2 font-bold text-emerald-800">
                        CutContour (#00FF00) OCG Verified ✓
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded border border-dashed border-[#dcd9ce] bg-[#faf9f6] p-2 text-[#6a6a64]">
                    Generate or upload a print file to view pixel, PPI, and
                    CutContour QC metrics.
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Downloadable Production Bundle */}
          {(order.print_file || order.receipt_file || order.label_file) && (
            <section className="rounded-md border border-[#dcd9ce] bg-white p-3.5 space-y-2.5">
              <div className="font-bold text-[#1b1b19]">
                Production &amp; Shipping Files
              </div>
              <div className="flex flex-wrap gap-2">
                {order.receipt_file && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        onPreviewPdf(
                          `KayraPrints Receipt #${order.order_number}`,
                          `/api/files/${encodeURIComponent(order.receipt_file!)}`
                        )
                      }
                      className="rounded bg-[#232a1c] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#2f3826]"
                    >
                      Preview Receipt PDF
                    </button>
                    <a
                      href={`/api/files/${encodeURIComponent(order.receipt_file)}?download=1`}
                      className="rounded border border-[#232a1c] bg-white px-3 py-1.5 text-[11px] font-bold text-[#232a1c] hover:bg-[#f5f5f2]"
                    >
                      Download Receipt
                    </a>
                  </>
                )}

                {order.print_file && (
                  <a
                    href={`/api/files/${encodeURIComponent(order.print_file)}?download=1`}
                    className="rounded bg-stone-800 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-stone-900"
                  >
                    {order.print_file.toLowerCase().endsWith(".pdf")
                      ? "Download CutContour PDF"
                      : order.print_file.toLowerCase().endsWith(".png")
                        ? "Download 300 PPI PNG"
                        : "Download Print TIFF"}
                  </a>
                )}

                {order.raster_file && (
                  <a
                    href={`/api/files/${encodeURIComponent(order.raster_file)}?download=1`}
                    className="rounded border border-[#dcd9ce] bg-white px-3 py-1.5 text-[11px] font-bold text-[#1b1b19] hover:bg-[#f5f5f2]"
                  >
                    Download Print PNG
                  </a>
                )}

                {order.label_file && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        onPreviewPdf(
                          `UPS 4x6 Label (${order.tracking_number ?? order.order_number})`,
                          `/api/files/${encodeURIComponent(order.label_file!)}`
                        )
                      }
                      className="rounded border border-[#dcd9ce] bg-white px-3 py-1.5 text-[11px] font-bold text-[#1b1b19] hover:bg-[#f5f5f2]"
                    >
                      Preview UPS Label
                    </button>
                    <a
                      href={`/api/files/${encodeURIComponent(order.label_file)}?download=1`}
                      className="rounded bg-amber-300 px-3 py-1.5 text-[11px] font-bold text-[#1b1b19] hover:bg-amber-400"
                    >
                      Download 4&times;6 Label
                    </a>
                  </>
                )}

                <a
                  href={`/api/orders/bundle?orderId=${encodeURIComponent(order.id)}`}
                  className="rounded bg-[#84e12e] px-3 py-1.5 text-[11px] font-bold text-[#1b1b19] hover:bg-[#74cc24]"
                >
                  Download ZIP Bundle
                </a>
              </div>

              {shipments.length > 0 && (
                <div className="space-y-1.5 border-t border-[#ebe9e1] pt-2 text-[11px]">
                  <div className="font-bold text-[#1b1b19]">
                    Facility Shipments ({shipments.length})
                  </div>
                  {shipments.map((s) => (
                    <div
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#ebe9e1] bg-[#faf9f6] px-2.5 py-1.5"
                    >
                      <span>
                        <strong>{s.facility}</strong> &middot; {s.carrier || "UPS"} &middot;{" "}
                        <span className="font-mono">{s.tracking_number}</span>
                      </span>
                      {s.label_file && (
                        <a
                          href={`/api/files/${encodeURIComponent(s.label_file)}?download=1`}
                          className="font-bold text-[#232a1c] underline"
                        >
                          Label PDF
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {order.tracking_number && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6a6a64]">
                    <span>
                      Tracking ({order.carrier || "UPS"}):{" "}
                      <strong className="font-mono text-[#1b1b19]">
                        {order.tracking_number}
                      </strong>
                    </span>
                    {order.tracking_push_status && (
                      <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                        {order.tracking_push_status}
                      </span>
                    )}
                  </div>

                  {emailDraft && (
                    <div className="rounded border border-emerald-200 bg-emerald-50 p-2.5 space-y-1.5 text-[11px]">
                      <div className="flex items-center justify-between">
                        <strong className="text-emerald-950">
                          Customer Dispatch Email Draft
                        </strong>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(
                                `Subject: ${emailDraft.subject}\n\n${emailDraft.body}`
                              );
                              setCopiedDraft(true);
                            } catch {
                              // ignore clipboard restriction
                            }
                          }}
                          className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-950"
                        >
                          {copiedDraft ? "Copied ✓" : "Copy Email"}
                        </button>
                      </div>
                      <div className="font-semibold text-emerald-900">
                        To: {emailDraft.to || "(no email)"} &middot;{" "}
                        {emailDraft.subject}
                      </div>
                      <pre className="whitespace-pre-wrap font-sans text-[11px] text-emerald-950 bg-white/70 rounded p-2 border border-emerald-200">
                        {emailDraft.body}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Drag & Drop Upload Print/Cut File */}
          <section className="rounded-md border border-[#dcd9ce] bg-white p-3.5 space-y-2">
            <div className="font-bold text-[#1b1b19]">
              Upload / Replace Customer Print or Cut File
            </div>
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              className={`flex cursor-pointer flex-col items-center justify-center rounded border-2 border-dashed p-4 text-center transition ${
                dragActive
                  ? "border-[#232a1c] bg-lime-50"
                  : "border-[#c7c3b6] bg-[#faf9f6] hover:border-[#232a1c]"
              } ${busy ? "opacity-50 pointer-events-none" : ""}`}
            >
              <div className="font-bold text-[#1b1b19]">
                Drag &amp; drop a file here, or click to browse
              </div>
              <div className="mt-1 text-[11px] text-[#6a6a64]">
                Accepts .tif, .tiff, CutContour .pdf, .png, .jpg (auto-builds
                Receipt PDF)
              </div>
              <input
                type="file"
                accept=".tif,.tiff,.pdf,.png,.jpg,.jpeg,.webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onUploadFile(order.id, f);
                  e.target.value = "";
                }}
              />
            </label>
          </section>

          {/* Inline Editable Customer & Shipping Form */}
          <form
            onSubmit={handleDetailsSubmit}
            className="rounded-md border border-[#dcd9ce] bg-white p-3.5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#1b1b19]">
                Customer &amp; Shipping Details (Inline Edit)
              </span>
              <span className="text-[10px] text-[#6a6a64]">
                Ordered: {order.order_date}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] font-semibold text-[#6a6a64]">
                  Recipient Name
                </label>
                <input
                  type="text"
                  required
                  value={shippingName}
                  onChange={(e) => setShippingName(e.target.value)}
                  className="mt-0.5 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-[#6a6a64]">
                  Buyer Email
                </label>
                <input
                  type="email"
                  value={buyerEmail}
                  onChange={(e) => setBuyerEmail(e.target.value)}
                  className="mt-0.5 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-semibold text-[#6a6a64]">
                Street Address
              </label>
              <input
                type="text"
                required
                value={street1}
                onChange={(e) => setStreet1(e.target.value)}
                className="mt-0.5 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 text-xs"
              />
            </div>

            <div className="grid grid-cols-4 gap-2">
              <div className="col-span-2">
                <label className="text-[10px] font-semibold text-[#6a6a64]">
                  City
                </label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="mt-0.5 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-[#6a6a64]">
                  State
                </label>
                <input
                  type="text"
                  required
                  value={stateCode}
                  onChange={(e) => setStateCode(e.target.value)}
                  className="mt-0.5 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-[#6a6a64]">
                  ZIP
                </label>
                <input
                  type="text"
                  required
                  value={zip}
                  onChange={(e) => setZip(e.target.value)}
                  className="mt-0.5 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] font-semibold text-[#6a6a64]">
                  Ship By Date
                </label>
                <input
                  type="text"
                  value={shipByDate}
                  onChange={(e) => setShipByDate(e.target.value)}
                  className="mt-0.5 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-[#6a6a64]">
                  Personalization Note / Name
                </label>
                <input
                  type="text"
                  value={personalization}
                  onChange={(e) => setPersonalization(e.target.value)}
                  placeholder="Optional"
                  className="mt-0.5 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-semibold text-[#6a6a64]">
                Operator Notes (Internal / Reprint Reason / QC)
              </label>
              <textarea
                rows={2}
                value={operatorNotes}
                onChange={(e) => setOperatorNotes(e.target.value)}
                placeholder="Add internal production or shipping notes..."
                className="mt-0.5 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={savingDetails}
              className="w-full rounded bg-[#232a1c] py-2 text-xs font-bold text-white hover:bg-[#2f3826] disabled:opacity-50"
            >
              {savingDetails ? "Saving..." : "Save Order Details"}
            </button>
          </form>
        </div>
      </aside>
    </div>
  );
}
