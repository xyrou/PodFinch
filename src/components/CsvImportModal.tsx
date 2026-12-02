"use client";

import React, { useEffect, useState } from "react";
import type { OrderRecord } from "@/lib/db";
import { useToast } from "@/components/ToastProvider";

export interface CsvImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: (orders: OrderRecord[]) => void;
}

const SAMPLE_CSV_CONTENT = [
  "OrderNumber,Channel,SKU,ListingId,Variations,BuyerName,BuyerEmail,Street1,City,State,Zip,Country,ItemTitle,ProductType,Material,Width,Height,Quantity,Personalization,TotalUSD,Note",
  '424900101,GOSHIPPO_ETSY,pf_nonwoven_92x64,,92x64 Traditional,"Jane Miller",jane@example.com,"742 Evergreen Ter, Apt 4",AUSTIN,TX,78701,US,"Italian Baroque Wall Mural",WALL_MURAL,traditional_nonwoven,90,64,1,,242.00,"Multi-item order row 1"',
  '424900101,GOSHIPPO_ETSY,pf_wwd18x11,,18in Wood Sign,"Jane Miller",jane@example.com,"742 Evergreen Ter, Apt 4",AUSTIN,TX,78701,US,"Racing Crew Wood Name Sign",WOOD_SIGN,mdf_6mm,18,11.3,1,OLIVER,64.50,"Multi-item order row 2"',
  '424900102,GOSHIPPO_ETSY,,1748293012,24in Wood Sign,"Alex Carter",alex@example.com,"18 Pine St",DENVER,CO,80202,US,"Racing Crew Wood Sign (No SKU Etsy Example)",WOOD_SIGN,mdf_6mm,24,15.1,1,BROOKLYN,85.50,"SKU blank matched via Etsy Listing ID"',
].join("\n");

export function CsvImportModal({
  open,
  onClose,
  onImported,
}: CsvImportModalProps) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [importing, setImporting] = useState(false);
  const [resultSummary, setResultSummary] = useState<{
    importedCount: number;
    skippedCount: number;
    errors: string[];
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setResultSummary(null);
    setErrorMsg(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleDownloadTemplate = () => {
    const blob = new Blob([SAMPLE_CSV_CONTENT], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "podfinch-orders-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setImporting(true);
    setErrorMsg(null);
    setResultSummary(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/orders/import-csv", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "CSV import failed.");
      }
      setResultSummary({
        importedCount: data.importedCount,
        skippedCount: data.skippedCount,
        errors: data.errors ?? [],
      });
      if (data.orders) onImported(data.orders);
      toast.success(
        `Imported ${data.importedCount} order(s) (${data.skippedCount} duplicate skipped).`
      );
    } catch (err) {
      const msg = (err as Error).message;
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-lg border border-[#dcd9ce] bg-white shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-[#e5e3db] bg-[#faf9f6] px-5 py-4">
          <div>
            <h2 className="text-base font-extrabold text-[#1b1b19]">
              Import Orders from CSV
            </h2>
            <p className="text-[11px] text-[#6a6a64]">
              Auto-applies 23&quot; wallpaper rounding, calculates pricing, and
              skips duplicate order numbers.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close CSV import modal"
            className="flex h-8 w-8 items-center justify-center rounded border border-[#dcd9ce] bg-white text-sm font-bold text-[#4a4943] hover:bg-[#ebe9e1]"
          >
            &#10005;
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between rounded border border-[#ebe9e1] bg-[#faf9f6] px-3 py-2">
            <span className="text-[#4a4943]">
              Need a reference header format?
            </span>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="font-bold text-[#232a1c] underline hover:text-[#4a4943]"
            >
              Download Sample CSV Template
            </button>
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
              const f = e.dataTransfer.files?.[0];
              if (f) setFile(f);
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded border-2 border-dashed p-6 text-center transition ${
              dragActive
                ? "border-[#232a1c] bg-lime-50"
                : "border-[#a7a394] bg-[#faf9f6] hover:border-[#232a1c]"
            }`}
          >
            <span className="font-bold text-[#1b1b19]">
              {file
                ? `${file.name} (${(file.size / 1024).toFixed(1)} KB)`
                : "Drag & drop your .csv file here, or click to browse"}
            </span>
            <span className="mt-1 text-[11px] text-[#6a6a64]">
              Supports Etsy / Shopify / custom spreadsheet CSV exports
            </span>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="hidden"
            />
          </label>

          {resultSummary && (
            <div className="rounded border border-emerald-200 bg-emerald-50 p-3 text-emerald-950 space-y-1">
              <div className="font-bold">
                Import Complete: {resultSummary.importedCount} imported &middot;{" "}
                {resultSummary.skippedCount} skipped
              </div>
              {resultSummary.errors.length > 0 && (
                <div className="text-[11px] text-red-800">
                  Row errors: {resultSummary.errors.join("; ")}
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="rounded border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-red-900">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-[#ebe9e1] pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-[#dcd9ce] bg-white px-4 py-2 text-xs font-bold text-[#1b1b19] hover:bg-[#f5f5f2]"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={!file || importing}
              className="rounded bg-[#84e12e] px-5 py-2 text-xs font-bold text-[#1b1b19] hover:bg-[#74cc24] disabled:opacity-50"
            >
              {importing ? "Importing..." : "Import Orders"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
