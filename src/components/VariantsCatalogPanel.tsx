"use client";

import React, { useEffect, useMemo, useState } from "react";
import type {
  CatalogVariantRecord,
  ChannelMappingRecord,
  ProductRecord,
} from "@/lib/db";
import type {
  CostCurrency,
  FacilityCode,
  MaterialCode,
  ProductType,
} from "@/lib/pricing";
import { useToast } from "@/components/ToastProvider";

export interface VariantsCatalogPanelProps {
  products: ProductRecord[];
}

const EMPTY_FORM = {
  id: "",
  sku: "",
  base_product_name: "Wood Wall Decor",
  category: "Wood Wall Decor",
  product_type: "WOOD_SIGN" as ProductType,
  material: "mdf_6mm" as MaterialCode,
  size_label: '24"x15"',
  width_in: 24,
  height_in: 15,
  is_sample: 0,
  price_bronze_usd: 42,
  price_silver_usd: 38,
  price_gold_usd: 36,
  price_platinum_usd: 34,
  unit_cost: 1250,
  cost_currency: "TRY" as CostCurrency,
  facility: "TURKEY_MDF" as FacilityCode,
  linked_product_id: "",
  mockup_label: '24" x 15"',
};

export function VariantsCatalogPanel({ products }: VariantsCatalogPanelProps) {
  const toast = useToast();
  const [variants, setVariants] = useState<CatalogVariantRecord[]>([]);
  const [mappings, setMappings] = useState<ChannelMappingRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [productFilter, setProductFilter] = useState("ALL");
  const [currencyFilter, setCurrencyFilter] = useState<"ALL" | CostCurrency>(
    "ALL"
  );
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [inlineEditId, setInlineEditId] = useState<string | null>(null);
  const [inlineCostVal, setInlineCostVal] = useState<string>("");

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkMultiplier, setBulkMultiplier] = useState("1.00");
  const [bulkUnitCost, setBulkUnitCost] = useState("");
  const [bulkFacility, setBulkFacility] = useState<"" | FacilityCode>("");

  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState(
    "sku,base_product_name,category,product_type,material,size_label,width_in,height_in,is_sample,price_bronze_usd,price_silver_usd,price_gold_usd,price_platinum_usd,unit_cost,cost_currency,facility\npf_wwd32x16,Wood Wall Decor,Wood Wall Decor,WOOD_SIGN,mdf_6mm,32x16,32,16,0,48,44,41,39,1450,TRY,TURKEY_MDF"
  );

  const [mappingsOpen, setMappingsOpen] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/catalog/variants");
      const data = await res.json();
      if (data.ok) {
        setVariants(data.variants ?? []);
        setMappings(data.mappings ?? []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const categories = useMemo(
    () => Array.from(new Set(variants.map((v) => v.category))),
    [variants]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return variants.filter((v) => {
      if (categoryFilter !== "ALL" && v.category !== categoryFilter) {
        return false;
      }
      if (productFilter !== "ALL" && v.linked_product_id !== productFilter) {
        return false;
      }
      if (currencyFilter !== "ALL" && v.cost_currency !== currencyFilter) {
        return false;
      }
      if (!q) return true;
      return (
        v.sku.toLowerCase().includes(q) ||
        v.base_product_name.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q) ||
        v.size_label.toLowerCase().includes(q)
      );
    });
  }, [variants, categoryFilter, productFilter, currencyFilter, search]);

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((v) => selectedIds.includes(v.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((v) => v.id));
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSaveVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/catalog/variants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upsert",
          variant: {
            ...form,
            linked_product_id: form.linked_product_id || null,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to save variant.");
      }
      setVariants(data.variants ?? []);
      setModalOpen(false);
      toast.success(`Saved variant SKU ${data.variant?.sku}`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleInlineCostSave = async (v: CatalogVariantRecord) => {
    const num = Number(inlineCostVal);
    if (!Number.isFinite(num) || num < 0) {
      toast.error("Cost must be a finite number >= 0.");
      return;
    }
    try {
      const res = await fetch("/api/catalog/variants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upsert",
          variant: { ...v, unit_cost: num },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Failed.");
      setVariants(data.variants ?? []);
      setInlineEditId(null);
      toast.success(`Updated cost for ${v.sku}`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const mult = Number(bulkMultiplier);
      const costNum = bulkUnitCost.trim() ? Number(bulkUnitCost) : undefined;
      const res = await fetch("/api/catalog/variants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "bulk_update",
          ids: selectedIds,
          priceMultiplier: Number.isFinite(mult) && mult > 0 ? mult : undefined,
          unit_cost: costNum,
          facility: bulkFacility || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Bulk update failed.");
      setVariants(data.variants ?? []);
      setBulkOpen(false);
      setSelectedIds([]);
      toast.success(`Updated ${data.updatedCount} variants.`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleCsvImport = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch("/api/catalog/variants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "import_csv", csvText }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "CSV import failed.");
      setVariants(data.variants ?? []);
      setCsvOpen(false);
      toast.success(`Imported/updated ${data.importedCount} SKU variants.`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleDeleteVariant = async (id: string, sku: string) => {
    try {
      const res = await fetch("/api/catalog/variants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", id }),
      });
      const data = await res.json();
      if (data.ok) {
        setVariants(data.variants ?? []);
        toast.success(`Deleted variant ${sku}`);
      }
    } catch {
      toast.error("Delete failed.");
    }
  };

  const handleDeleteMapping = async (id: string) => {
    const res = await fetch("/api/catalog/variants", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_mapping", id }),
    });
    const data = await res.json();
    if (data.ok) {
      setMappings(data.mappings ?? []);
      toast.success("Removed channel mapping rule.");
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Top Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[#dcd9ce] bg-white p-4">
        <div>
          <h2 className="text-base font-bold text-[#1b1b19]">
            Catalog / Variants ({variants.length} SKUs)
          </h2>
          <p className="text-[11px] text-[#6a6a64]">
            Manage PodFinch base SKUs (`pf_*` / LogicaPod `lp_*` compatible),
            4-tier USD pricing (Bronze–Platinum), and USD / TRY unit production
            costs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMappingsOpen((v) => !v)}
            className="rounded border border-[#dcd9ce] bg-white px-3 py-1.5 text-xs font-bold text-[#1b1b19] hover:bg-[#ebe9e1]"
          >
            Remembered Etsy Mappings ({mappings.length})
          </button>
          <button
            type="button"
            onClick={() => setCsvOpen(true)}
            className="rounded border border-[#dcd9ce] bg-white px-3 py-1.5 text-xs font-bold text-[#1b1b19] hover:bg-[#ebe9e1]"
          >
            Bulk Import SKU CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setForm(EMPTY_FORM);
              setModalOpen(true);
            }}
            className="rounded bg-[#232a1c] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#2f3826]"
          >
            + Add Variant SKU
          </button>
        </div>
      </div>

      {/* Filters Row */}
      <div className="flex flex-wrap items-center gap-2 rounded-sm border border-[#dcd9ce] bg-white p-3 text-xs">
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5 font-medium"
        >
          <option value="ALL">All Categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={productFilter}
          onChange={(e) => setProductFilter(e.target.value)}
          className="rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5 font-medium max-w-[200px]"
        >
          <option value="ALL">All Linked Designs</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search SKU, product, category, or size..."
          className="flex-1 min-w-[200px] rounded border border-[#dcd9ce] px-3 py-1.5"
        />

        <select
          value={currencyFilter}
          onChange={(e) =>
            setCurrencyFilter(e.target.value as "ALL" | CostCurrency)
          }
          className="rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5 font-medium"
        >
          <option value="ALL">Cost Currency: All</option>
          <option value="USD">USD ($)</option>
          <option value="TRY">TRY (₺)</option>
        </select>

        <button
          type="button"
          onClick={() => {
            setCategoryFilter("ALL");
            setProductFilter("ALL");
            setCurrencyFilter("ALL");
            setSearch("");
          }}
          className="rounded border border-[#dcd9ce] px-2.5 py-1.5 font-semibold text-[#6a6a64] hover:bg-[#f5f5f2]"
        >
          Clear Filters
        </button>

        {selectedIds.length > 0 && (
          <button
            type="button"
            onClick={() => setBulkOpen(true)}
            className="rounded bg-[#84e12e] px-3 py-1.5 font-bold text-[#1b1b19] hover:bg-[#74cc24]"
          >
            Bulk Edit Selected ({selectedIds.length})
          </button>
        )}
      </div>

      {/* Remembered Etsy/Channel Mappings Drawer Section */}
      {mappingsOpen && (
        <div className="rounded-sm border border-[#dcd9ce] bg-white p-4 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-[#1b1b19]">
              Saved SKU / Etsy Listing Mappings ({mappings.length})
            </h3>
            <span className="text-[11px] text-[#6a6a64]">
              Automatically matches future SKU-less Etsy &amp; marketplace
              orders
            </span>
          </div>
          {mappings.length === 0 ? (
            <div className="text-[#6a6a64] py-2">
              No persistent mappings saved yet. Link an unmatched order in Orders
              &amp; check &quot;Remember mapping&quot; to create one.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#ebe9e1] text-[10px] uppercase text-[#6a6a64]">
                  <tr>
                    <th className="py-1.5 pr-3">Rule Type</th>
                    <th className="py-1.5 px-3">Match Key</th>
                    <th className="py-1.5 px-3">Linked Product</th>
                    <th className="py-1.5 px-3">Variant SKU</th>
                    <th className="py-1.5 pl-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f5f5f2]">
                  {mappings.map((m) => {
                    const p = products.find((x) => x.id === m.product_id);
                    return (
                      <tr key={m.id}>
                        <td className="py-1.5 pr-3 font-bold text-[#1b1b19]">
                          {m.match_type}
                        </td>
                        <td className="py-1.5 px-3 font-mono text-[11px]">
                          {m.match_key}
                        </td>
                        <td className="py-1.5 px-3">
                          {p?.title || m.product_id}
                        </td>
                        <td className="py-1.5 px-3 font-mono text-[11px]">
                          {m.variant_sku || "—"}
                        </td>
                        <td className="py-1.5 pl-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteMapping(m.id)}
                            className="text-red-700 font-bold hover:underline"
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Main Variant Table */}
      <div className="overflow-x-auto rounded-sm border border-[#dcd9ce] bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#dcd9ce] bg-[#f5f5f2] text-[10px] uppercase tracking-wider text-[#6a6a64]">
            <tr>
              <th className="p-3 w-8">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleSelectAll}
                />
              </th>
              <th className="p-3">Product / Variant SKU</th>
              <th className="p-3">Size / Spec</th>
              <th className="p-3">4-Tier Sale Prices (USD)</th>
              <th className="p-3">Unit Production Cost</th>
              <th className="p-3">Facility</th>
              <th className="p-3">Linked Design</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#ebe9e1]">
            {loading ? (
              <tr>
                <td colSpan={8} className="p-8 text-center text-[#6a6a64]">
                  Loading SKU variants...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-8 text-center text-[#6a6a64]">
                  No variants match the active filter.
                </td>
              </tr>
            ) : (
              filtered.map((v) => {
                const linkedProd = products.find(
                  (p) => p.id === v.linked_product_id
                );
                return (
                  <tr key={v.id} className="hover:bg-[#faf9f6]">
                    <td className="p-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(v.id)}
                        onChange={() => toggleSelect(v.id)}
                      />
                    </td>
                    <td className="p-3">
                      <div className="font-bold text-[#1b1b19]">
                        {v.base_product_name}
                      </div>
                      <div className="font-mono text-[11px] text-[#6a6a64]">
                        {v.sku} &middot; {v.category}
                      </div>
                    </td>
                    <td className="p-3 font-semibold text-[#4a4943]">
                      {v.size_label}
                    </td>
                    <td className="p-3">
                      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px] font-mono">
                        <span>
                          BRZ: <strong>${v.price_bronze_usd.toFixed(2)}</strong>
                        </span>
                        <span>
                          SLV: <strong>${v.price_silver_usd.toFixed(2)}</strong>
                        </span>
                        <span>
                          GLD: <strong>${v.price_gold_usd.toFixed(2)}</strong>
                        </span>
                        <span>
                          PLT: <strong>${v.price_platinum_usd.toFixed(2)}</strong>
                        </span>
                      </div>
                    </td>
                    <td className="p-3">
                      {inlineEditId === v.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="0.01"
                            value={inlineCostVal}
                            onChange={(e) => setInlineCostVal(e.target.value)}
                            className="w-20 rounded border border-[#232a1c] px-1.5 py-0.5 text-xs font-bold"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => handleInlineCostSave(v)}
                            className="rounded bg-[#232a1c] px-1.5 py-0.5 text-[10px] font-bold text-white"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setInlineEditId(null)}
                            className="text-[10px] text-[#6a6a64]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-[#1b1b19]">
                            {v.cost_currency === "TRY" ? "₺" : "$"}
                            {v.unit_cost.toLocaleString("en-US", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </span>
                          <span className="rounded bg-stone-100 px-1 py-0.5 text-[9px] font-bold text-[#6a6a64]">
                            {v.cost_currency}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setInlineEditId(v.id);
                              setInlineCostVal(String(v.unit_cost));
                            }}
                            title="Quick edit cost"
                            className="text-[11px] text-[#6a6a64] hover:text-[#1b1b19]"
                          >
                            &#9998;
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="p-3">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          v.facility === "TURKEY_MDF"
                            ? "bg-amber-100 text-amber-900"
                            : "bg-emerald-100 text-emerald-900"
                        }`}
                      >
                        {v.facility === "TURKEY_MDF"
                          ? "Turkey MDF"
                          : "Houston US"}
                      </span>
                    </td>
                    <td className="p-3 text-[11px] text-[#4a4943]">
                      {linkedProd ? (
                        <span className="font-medium">{linkedProd.title}</span>
                      ) : (
                        <span className="text-[#6a6a64]">Category Default</span>
                      )}
                    </td>
                    <td className="p-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => {
                          setForm({
                            id: v.id,
                            sku: v.sku,
                            base_product_name: v.base_product_name,
                            category: v.category,
                            product_type: v.product_type,
                            material: v.material,
                            size_label: v.size_label,
                            width_in: v.width_in,
                            height_in: v.height_in,
                            is_sample: v.is_sample,
                            price_bronze_usd: v.price_bronze_usd,
                            price_silver_usd: v.price_silver_usd,
                            price_gold_usd: v.price_gold_usd,
                            price_platinum_usd: v.price_platinum_usd,
                            unit_cost: v.unit_cost,
                            cost_currency: v.cost_currency,
                            facility: v.facility,
                            linked_product_id: v.linked_product_id || "",
                            mockup_label: v.mockup_label,
                          });
                          setModalOpen(true);
                        }}
                        className="font-bold text-[#232a1c] hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteVariant(v.id, v.sku)}
                        className="font-bold text-red-700 hover:underline"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Variant Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleSaveVariant}
            className="w-full max-w-2xl rounded-lg border border-[#dcd9ce] bg-white p-6 space-y-4 text-xs shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-[#ebe9e1] pb-3">
              <h3 className="text-base font-bold text-[#1b1b19]">
                {form.id ? `Edit Variant (${form.sku})` : "Add New Variant SKU"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-sm font-bold text-[#6a6a64]"
              >
                &times;
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold">Variant SKU *</label>
                <input
                  type="text"
                  required
                  value={form.sku}
                  onChange={(e) => setForm({ ...form, sku: e.target.value })}
                  placeholder="pf_wwd24x15"
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="font-bold">Base Product Name</label>
                <input
                  type="text"
                  required
                  value={form.base_product_name}
                  onChange={(e) =>
                    setForm({ ...form, base_product_name: e.target.value })
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="font-bold">Category</label>
                <input
                  type="text"
                  value={form.category}
                  onChange={(e) =>
                    setForm({ ...form, category: e.target.value })
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="font-bold">Size Label</label>
                <input
                  type="text"
                  value={form.size_label}
                  onChange={(e) =>
                    setForm({ ...form, size_label: e.target.value })
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="font-bold">Product Type</label>
                <select
                  value={form.product_type}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      product_type: e.target.value as ProductType,
                    })
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5"
                >
                  <option value="WALL_MURAL">WALL_MURAL</option>
                  <option value="SEAMLESS_ROLL">SEAMLESS_ROLL</option>
                  <option value="WOOD_SIGN">WOOD_SIGN</option>
                  <option value="STICKER">STICKER</option>
                  <option value="POSTER">POSTER</option>
                </select>
              </div>
              <div>
                <label className="font-bold">Production Facility</label>
                <select
                  value={form.facility}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      facility: e.target.value as FacilityCode,
                    })
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5"
                >
                  <option value="HOUSTON_US">HOUSTON_US</option>
                  <option value="TURKEY_MDF">TURKEY_MDF</option>
                </select>
              </div>
              <div>
                <label className="font-bold">Width (in)</label>
                <input
                  type="number"
                  step="0.1"
                  value={form.width_in}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      width_in: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="font-bold">Height (in)</label>
                <input
                  type="number"
                  step="0.1"
                  value={form.height_in}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      height_in: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="font-bold">Unit Cost</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.unit_cost}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      unit_cost: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="font-bold">Cost Currency</label>
                <select
                  value={form.cost_currency}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cost_currency: e.target.value as CostCurrency,
                    })
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5"
                >
                  <option value="USD">USD ($)</option>
                  <option value="TRY">TRY (₺)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 border-t border-[#ebe9e1] pt-3">
              <div>
                <label className="text-[11px] font-bold">Bronze ($)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.price_bronze_usd}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      price_bronze_usd: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2 py-1"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold">Silver ($)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.price_silver_usd}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      price_silver_usd: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2 py-1"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold">Gold ($)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.price_gold_usd}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      price_gold_usd: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2 py-1"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold">Platinum ($)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.price_platinum_usd}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      price_platinum_usd: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2 py-1"
                />
              </div>
            </div>

            <div>
              <label className="font-bold">Default Linked Design</label>
              <select
                value={form.linked_product_id}
                onChange={(e) =>
                  setForm({ ...form, linked_product_id: e.target.value })
                }
                className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5"
              >
                <option value="">-- Category Default --</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.sku || p.slug})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#ebe9e1] pt-3">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded border border-[#dcd9ce] px-4 py-2 font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded bg-[#232a1c] px-4 py-2 font-bold text-white"
              >
                {saving ? "Saving..." : "Save Variant"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk Edit Modal */}
      {bulkOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleBulkSubmit}
            className="w-full max-w-md rounded-lg border border-[#dcd9ce] bg-white p-6 space-y-4 text-xs shadow-xl"
          >
            <h3 className="text-base font-bold text-[#1b1b19]">
              Bulk Edit {selectedIds.length} Variants
            </h3>
            <div>
              <label className="font-bold">
                Tier Price Multiplier (e.g. 1.05 for +5%)
              </label>
              <input
                type="number"
                step="0.01"
                value={bulkMultiplier}
                onChange={(e) => setBulkMultiplier(e.target.value)}
                className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-1.5"
              />
            </div>
            <div>
              <label className="font-bold">
                Override Unit Cost (leave empty to keep current)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={bulkUnitCost}
                onChange={(e) => setBulkUnitCost(e.target.value)}
                className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-1.5"
              />
            </div>
            <div>
              <label className="font-bold">Override Facility (optional)</label>
              <select
                value={bulkFacility}
                onChange={(e) =>
                  setBulkFacility(e.target.value as "" | FacilityCode)
                }
                className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-3 py-1.5"
              >
                <option value="">-- Keep Existing --</option>
                <option value="HOUSTON_US">HOUSTON_US</option>
                <option value="TURKEY_MDF">TURKEY_MDF</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="rounded border border-[#dcd9ce] px-4 py-2 font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-[#232a1c] px-4 py-2 font-bold text-white"
              >
                Apply Bulk Edit
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CSV Import Modal */}
      {csvOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleCsvImport}
            className="w-full max-w-2xl rounded-lg border border-[#dcd9ce] bg-white p-6 space-y-4 text-xs shadow-xl"
          >
            <h3 className="text-base font-bold text-[#1b1b19]">
              Bulk Import Variant SKUs via CSV
            </h3>
            <textarea
              rows={8}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full rounded border border-[#dcd9ce] p-2.5 font-mono text-[11px]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCsvOpen(false)}
                className="rounded border border-[#dcd9ce] px-4 py-2 font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-[#232a1c] px-4 py-2 font-bold text-white"
              >
                Import CSV Variants
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
