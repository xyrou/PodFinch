"use client";

import React, { useEffect, useState } from "react";
import type { ProductRecord } from "@/lib/db";
import type { ProductType } from "@/lib/pricing";
import { useToast } from "@/components/ToastProvider";

export interface ProductManageModalProps {
  open: boolean;
  product: ProductRecord | null;
  onClose: () => void;
  onSaved: (products: ProductRecord[]) => void;
}

function parseTagsCsv(rawTags: string): string {
  try {
    const arr = JSON.parse(rawTags);
    if (Array.isArray(arr)) return arr.join(", ");
  } catch {
    // ignore
  }
  return "";
}

export function ProductManageModal({
  open,
  product,
  onClose,
  onSaved,
}: ProductManageModalProps) {
  const toast = useToast();
  const isEdit = Boolean(product);

  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [productType, setProductType] = useState<ProductType>("WALL_MURAL");
  const [defaultW, setDefaultW] = useState<number>(90);
  const [defaultH, setDefaultH] = useState<number>(64);
  const [repeatIn, setRepeatIn] = useState<number>(24);
  const [tags, setTags] = useState("");
  const [sku, setSku] = useState("");
  const [skuAliases, setSkuAliases] = useState("");
  const [masterFile, setMasterFile] = useState<File | null>(null);
  const [previewFile, setPreviewFile] = useState<File | null>(null);
  const [dragMaster, setDragMaster] = useState(false);

  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (product) {
      setTitle(product.title);
      setSubtitle(product.subtitle);
      setProductType(product.product_type);
      setDefaultW(product.default_w_in);
      setDefaultH(product.default_h_in);
      setRepeatIn(product.repeat_in || 24);
      setTags(parseTagsCsv(product.tags));
      setSku(product.sku || "");
      setSkuAliases(parseTagsCsv(product.sku_aliases || "[]"));
    } else {
      setTitle("");
      setSubtitle("");
      setProductType("WALL_MURAL");
      setDefaultW(90);
      setDefaultH(64);
      setRepeatIn(24);
      setTags("");
      setSku("");
      setSkuAliases("");
    }
    setMasterFile(null);
    setPreviewFile(null);
    setConfirmDelete(false);
    setErrorMsg(null);
  }, [open, product]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      const fd = new FormData();
      if (product) fd.append("id", product.id);
      fd.append("title", title.trim());
      fd.append("subtitle", subtitle.trim());
      fd.append("product_type", productType);
      fd.append("default_w_in", String(defaultW));
      fd.append("default_h_in", String(defaultH));
      fd.append("repeat_in", String(repeatIn));
      fd.append("tags", tags);
      fd.append("sku", sku.trim());
      fd.append("sku_aliases", skuAliases.trim());
      if (masterFile) fd.append("masterFile", masterFile);
      if (previewFile) fd.append("previewFile", previewFile);

      const res = await fetch("/api/catalog/products", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to save product.");
      }
      toast.success(
        isEdit
          ? `Updated catalog product "${data.product.title}".`
          : `Added "${data.product.title}" to catalog.`
      );
      onSaved(data.products ?? []);
      onClose();
    } catch (err) {
      const msg = (err as Error).message;
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!product) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/catalog/products?id=${encodeURIComponent(product.id)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to delete product.");
      }
      toast.info(`Deleted "${product.title}" from catalog.`);
      onSaved(data.products ?? []);
      onClose();
    } catch (err) {
      const msg = (err as Error).message;
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="my-auto w-full max-w-2xl rounded-lg border border-[#dcd9ce] bg-white shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-[#e5e3db] bg-[#faf9f6] px-5 py-4">
          <div>
            <h2 className="text-base font-extrabold text-[#1b1b19]">
              {isEdit ? "Edit Catalog Product" : "Add New Catalog Product"}
            </h2>
            <p className="text-[11px] text-[#6a6a64]">
              Upload a master print file (.tif, .png, .jpg, .pdf) — preview
              thumbnails are auto-generated if omitted.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product modal"
            className="flex h-8 w-8 items-center justify-center rounded border border-[#dcd9ce] bg-white text-sm font-bold text-[#4a4943] hover:bg-[#ebe9e1]"
          >
            &#10005;
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {isEdit && product?.preview_url && (
            <div className="flex items-center gap-3 rounded border border-[#ebe9e1] bg-[#faf9f6] p-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={product.preview_url}
                alt={product.title}
                className="h-14 w-14 rounded border border-[#dcd9ce] object-cover bg-white"
              />
              <div className="min-w-0">
                <div className="font-bold text-[#1b1b19] truncate">
                  Current Master: {product.master_path.split(/[\\/]/).pop()}
                </div>
                <div className="text-[11px] text-[#6a6a64]">
                  Slug: {product.slug} &middot; Ratio: {product.aspect_ratio}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="font-bold text-[#1b1b19]">Product Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Vintage Mediterranean Olive Grove Wall Mural"
                className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-2 text-xs font-semibold"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="font-bold text-[#1b1b19]">Subtitle</label>
              <input
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="e.g., 150 PPI Master · Custom 23&quot; Panel Sizing"
                className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="font-bold text-[#1b1b19]">Product Type</label>
              <select
                value={productType}
                onChange={(e) => setProductType(e.target.value as ProductType)}
                className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-3 py-2 text-xs font-semibold"
              >
                <option value="WALL_MURAL">WALL_MURAL (23&quot; Step)</option>
                <option value="SEAMLESS_ROLL">
                  SEAMLESS_ROLL (24&quot; Repeat)
                </option>
                <option value="WOOD_SIGN">WOOD_SIGN (6mm MDF)</option>
                <option value="STICKER">STICKER (3M CutContour)</option>
                <option value="POSTER">POSTER (300 PPI Art)</option>
              </select>
            </div>

            <div>
              <label className="font-bold text-[#1b1b19]">
                Tags (comma separated)
              </label>
              <input
                type="text"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="botanical, mural, peel and stick"
                className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="font-bold text-[#1b1b19]">
                Design SKU (for Order Matching)
              </label>
              <input
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="e.g., PF-MURAL-BAROQUE"
                className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="font-bold text-[#1b1b19]">
                SKU Aliases (comma separated)
              </label>
              <input
                type="text"
                value={skuAliases}
                onChange={(e) => setSkuAliases(e.target.value)}
                placeholder="e.g., ETSY-BAROQUE-01, LP-BAROQUE"
                className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="font-bold text-[#1b1b19]">
                Default Width (in)
              </label>
              <input
                type="number"
                step="0.1"
                min={2}
                required
                value={defaultW}
                onChange={(e) => setDefaultW(parseFloat(e.target.value) || 24)}
                className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-2 text-xs font-bold"
              />
            </div>

            <div>
              <label className="font-bold text-[#1b1b19]">
                Default Height (in)
              </label>
              <input
                type="number"
                step="0.1"
                min={2}
                required
                value={defaultH}
                onChange={(e) => setDefaultH(parseFloat(e.target.value) || 24)}
                className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-2 text-xs font-bold"
              />
            </div>

            {productType === "SEAMLESS_ROLL" && (
              <div className="sm:col-span-2">
                <label className="font-bold text-[#1b1b19]">
                  Seamless Pattern Repeat (in)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={4}
                  value={repeatIn}
                  onChange={(e) => setRepeatIn(parseFloat(e.target.value) || 24)}
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-2 text-xs font-bold"
                />
              </div>
            )}
          </div>

          {/* Master Artwork Drag & Drop */}
          <div className="space-y-2">
            <label className="block font-bold text-[#1b1b19]">
              Master Print / Cut Artwork{" "}
              {isEdit ? "(Optional — leave blank to keep current)" : ""}
            </label>
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragMaster(true);
              }}
              onDragLeave={() => setDragMaster(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragMaster(false);
                const f = e.dataTransfer.files?.[0];
                if (f) setMasterFile(f);
              }}
              className={`flex cursor-pointer flex-col items-center justify-center rounded border-2 border-dashed p-4 text-center transition ${
                dragMaster
                  ? "border-[#232a1c] bg-lime-50"
                  : "border-[#a7a394] bg-[#faf9f6] hover:border-[#232a1c]"
              }`}
            >
              <span className="font-bold text-[#1b1b19]">
                {masterFile
                  ? `Selected: ${masterFile.name} (${(masterFile.size / (1024 * 1024)).toFixed(2)} MB)`
                  : "Drag & drop master artwork (.tif, .png, .jpg, .pdf) or click to browse"}
              </span>
              <input
                type="file"
                accept=".tif,.tiff,.png,.jpg,.jpeg,.webp,.pdf"
                onChange={(e) => setMasterFile(e.target.files?.[0] ?? null)}
                className="hidden"
              />
            </label>
          </div>

          <div>
            <label className="block font-bold text-[#1b1b19]">
              Custom Catalog Thumbnail (Optional — auto-generated from master if
              empty)
            </label>
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp"
              onChange={(e) => setPreviewFile(e.target.files?.[0] ?? null)}
              className="mt-1 block w-full rounded border border-[#dcd9ce] bg-white px-3 py-1.5 text-[11px]"
            />
          </div>

          {errorMsg && (
            <div className="rounded border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-red-900">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ebe9e1] pt-3">
            {isEdit ? (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold text-red-700">
                    Delete permanently?
                  </span>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleDelete}
                    className="rounded bg-red-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-red-700"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="rounded border border-[#dcd9ce] px-2.5 py-1.5 text-[11px] font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="rounded border border-red-200 bg-red-50 px-3 py-1.5 text-[11px] font-bold text-red-700 hover:bg-red-100"
                >
                  Delete Product
                </button>
              )
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded border border-[#dcd9ce] bg-white px-4 py-2 text-xs font-bold text-[#1b1b19] hover:bg-[#f5f5f2]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded bg-[#84e12e] px-5 py-2 text-xs font-bold text-[#1b1b19] hover:bg-[#74cc24] disabled:opacity-50"
              >
                {saving
                  ? "Saving..."
                  : isEdit
                    ? "Save Changes"
                    : "Create Product"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
