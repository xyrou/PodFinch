import { NextResponse } from "next/server";
import {
  bulkUpdateCatalogVariants,
  deleteCatalogVariant,
  deleteChannelMapping,
  getCatalogVariants,
  getChannelMappings,
  getProducts,
  upsertCatalogVariant,
  type CatalogVariantRecord,
} from "@/lib/db";
import type {
  CostCurrency,
  FacilityCode,
  MaterialCode,
  ProductType,
} from "@/lib/pricing";
import {
  enforceApiSecurity,
  safeErrorMessage,
  sanitizeIdentifier,
} from "@/lib/security";

const ALLOWED_TYPES: ProductType[] = [
  "WALL_MURAL",
  "SEAMLESS_ROLL",
  "WOOD_SIGN",
  "STICKER",
  "POSTER",
];

const ALLOWED_MATERIALS: MaterialCode[] = [
  "traditional_nonwoven",
  "3m_vinyl",
  "textured_peel_stick",
  "mdf_6mm",
  "vinyl_sticker",
  "archival_poster",
];

function isFiniteNonNeg(v: unknown, max = 1000000): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;
}

function parseSimpleCsv(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const text = raw.replace(/^\uFEFF/, "");

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field.trim());
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}

export async function GET(req: Request) {
  const denied = enforceApiSecurity(req, {
    requireSameOrigin: false,
    requireAdmin: true,
  });
  if (denied) return denied;

  return NextResponse.json({
    ok: true,
    variants: getCatalogVariants(),
    mappings: getChannelMappings(),
    products: getProducts(),
  });
}

export async function POST(req: Request) {
  const denied = enforceApiSecurity(req);
  if (denied) return denied;

  try {
    const body = (await req.json()) as {
      action:
        | "upsert"
        | "bulk_update"
        | "import_csv"
        | "delete"
        | "delete_mapping";
      variant?: Partial<CatalogVariantRecord>;
      ids?: string[];
      unit_cost?: number;
      cost_currency?: CostCurrency;
      priceMultiplier?: number;
      facility?: FacilityCode;
      linked_product_id?: string | null;
      csvText?: string;
      id?: string;
    };

    if (body.action === "delete") {
      if (!body.id) {
        return NextResponse.json(
          { ok: false, error: "Variant id is required." },
          { status: 400 }
        );
      }
      deleteCatalogVariant(body.id);
      return NextResponse.json({
        ok: true,
        variants: getCatalogVariants(),
      });
    }

    if (body.action === "delete_mapping") {
      if (!body.id) {
        return NextResponse.json(
          { ok: false, error: "Mapping id is required." },
          { status: 400 }
        );
      }
      deleteChannelMapping(body.id);
      return NextResponse.json({
        ok: true,
        mappings: getChannelMappings(),
      });
    }

    if (body.action === "bulk_update") {
      if (!Array.isArray(body.ids) || body.ids.length === 0) {
        return NextResponse.json(
          { ok: false, error: "Select at least one variant." },
          { status: 400 }
        );
      }
      if (body.ids.length > 200) {
        return NextResponse.json(
          { ok: false, error: "Bulk update limited to 200 variants at once." },
          { status: 400 }
        );
      }
      if (body.unit_cost !== undefined && !isFiniteNonNeg(body.unit_cost)) {
        return NextResponse.json(
          { ok: false, error: "Invalid unit_cost: must be finite >= 0." },
          { status: 400 }
        );
      }
      if (
        body.priceMultiplier !== undefined &&
        (typeof body.priceMultiplier !== "number" ||
          !Number.isFinite(body.priceMultiplier) ||
          body.priceMultiplier <= 0 ||
          body.priceMultiplier > 20)
      ) {
        return NextResponse.json(
          { ok: false, error: "Invalid priceMultiplier." },
          { status: 400 }
        );
      }
      const count = bulkUpdateCatalogVariants(body.ids, {
        unit_cost: body.unit_cost,
        cost_currency:
          body.cost_currency === "TRY" || body.cost_currency === "USD"
            ? body.cost_currency
            : undefined,
        priceMultiplier: body.priceMultiplier,
        facility:
          body.facility === "TURKEY_MDF" || body.facility === "HOUSTON_US"
            ? body.facility
            : undefined,
        linked_product_id: body.linked_product_id,
      });
      return NextResponse.json({
        ok: true,
        updatedCount: count,
        variants: getCatalogVariants(),
      });
    }

    if (body.action === "import_csv") {
      const raw = body.csvText ?? "";
      const rows = parseSimpleCsv(raw);
      if (rows.length < 2) {
        return NextResponse.json(
          { ok: false, error: "CSV must include header row and at least 1 variant row." },
          { status: 400 }
        );
      }
      const headers = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9_]/g, ""));
      let imported = 0;
      for (const r of rows.slice(1)) {
        const rec: Record<string, string> = {};
        headers.forEach((h, idx) => {
          rec[h] = r[idx] ?? "";
        });
        const rawSku = (rec.sku || "").trim();
        if (!rawSku) continue;
        const cleanSku = sanitizeIdentifier(rawSku, 48);
        const ptRaw = (rec.product_type || "WALL_MURAL").toUpperCase() as ProductType;
        const pt = ALLOWED_TYPES.includes(ptRaw) ? ptRaw : "WALL_MURAL";
        const matRaw = (rec.material || "traditional_nonwoven") as MaterialCode;
        const mat = ALLOWED_MATERIALS.includes(matRaw) ? matRaw : "traditional_nonwoven";
        const bronze = Number(rec.price_bronze_usd || rec.bronze || 0);
        const silver = Number(rec.price_silver_usd || rec.silver || bronze);
        const gold = Number(rec.price_gold_usd || rec.gold || silver);
        const plat = Number(rec.price_platinum_usd || rec.platinum || gold);
        const cost = Number(rec.unit_cost || 0);
        const w = Number(rec.width_in || 24);
        const h = Number(rec.height_in || 24);
        if (
          !isFiniteNonNeg(bronze) ||
          !isFiniteNonNeg(silver) ||
          !isFiniteNonNeg(gold) ||
          !isFiniteNonNeg(plat) ||
          !isFiniteNonNeg(cost) ||
          !Number.isFinite(w) ||
          w <= 0 ||
          !Number.isFinite(h) ||
          h <= 0
        ) {
          return NextResponse.json(
            { ok: false, error: `Invalid numeric price/cost/size on SKU '${cleanSku}'.` },
            { status: 400 }
          );
        }
        const curr: CostCurrency =
          rec.cost_currency?.toUpperCase() === "TRY" ? "TRY" : "USD";
        const fac: FacilityCode =
          rec.facility?.toUpperCase() === "TURKEY_MDF" || pt === "WOOD_SIGN"
            ? "TURKEY_MDF"
            : "HOUSTON_US";
        upsertCatalogVariant({
          id: `var-${cleanSku}`,
          sku: cleanSku,
          base_product_name: rec.base_product_name || "Custom POD Variant",
          category: rec.category || "Wallpaper",
          product_type: pt,
          material: mat,
          size_label: rec.size_label || `${w}"x${h}"`,
          width_in: w,
          height_in: h,
          is_sample: /^(1|true|yes)$/i.test(rec.is_sample || "") ? 1 : 0,
          price_bronze_usd: bronze,
          price_silver_usd: silver,
          price_gold_usd: gold,
          price_platinum_usd: plat,
          unit_cost: cost,
          cost_currency: curr,
          facility: fac,
          linked_product_id: rec.linked_product_id || null,
          mockup_label: rec.mockup_label || `${w}" x ${h}"`,
        });
        imported++;
      }
      return NextResponse.json({
        ok: true,
        importedCount: imported,
        variants: getCatalogVariants(),
      });
    }

    // Single upsert
    const v = body.variant;
    if (!v || !v.sku?.trim()) {
      return NextResponse.json(
        { ok: false, error: "Variant SKU is required." },
        { status: 400 }
      );
    }
    const cleanSku = sanitizeIdentifier(v.sku.trim(), 48);
    const widthIn = Number(v.width_in ?? 24);
    const heightIn = Number(v.height_in ?? 24);
    const bronze = Number(v.price_bronze_usd ?? 0);
    const silver = Number(v.price_silver_usd ?? bronze);
    const gold = Number(v.price_gold_usd ?? silver);
    const platinum = Number(v.price_platinum_usd ?? gold);
    const unitCost = Number(v.unit_cost ?? 0);

    if (
      !Number.isFinite(widthIn) ||
      widthIn <= 0 ||
      widthIn > 500 ||
      !Number.isFinite(heightIn) ||
      heightIn <= 0 ||
      heightIn > 500
    ) {
      return NextResponse.json(
        { ok: false, error: "Width and height must be finite numbers between 0.1 and 500." },
        { status: 400 }
      );
    }
    if (
      !isFiniteNonNeg(bronze) ||
      !isFiniteNonNeg(silver) ||
      !isFiniteNonNeg(gold) ||
      !isFiniteNonNeg(platinum) ||
      !isFiniteNonNeg(unitCost)
    ) {
      return NextResponse.json(
        { ok: false, error: "Tier prices and unit cost must be finite numbers >= 0." },
        { status: 400 }
      );
    }

    const pt = ALLOWED_TYPES.includes(v.product_type as ProductType)
      ? (v.product_type as ProductType)
      : "WALL_MURAL";
    const mat = ALLOWED_MATERIALS.includes(v.material as MaterialCode)
      ? (v.material as MaterialCode)
      : "traditional_nonwoven";
    const costCurrency: CostCurrency =
      v.cost_currency === "TRY" ? "TRY" : "USD";
    const facility: FacilityCode =
      v.facility === "TURKEY_MDF" ? "TURKEY_MDF" : "HOUSTON_US";

    const saved = upsertCatalogVariant({
      id: v.id?.trim() || `var-${cleanSku}`,
      sku: cleanSku,
      base_product_name: (v.base_product_name || "Custom POD Variant").trim(),
      category: (v.category || "Wallpaper").trim(),
      product_type: pt,
      material: mat,
      size_label: (v.size_label || `${widthIn}"x${heightIn}"`).trim(),
      width_in: widthIn,
      height_in: heightIn,
      is_sample: Number(v.is_sample) === 1 ? 1 : 0,
      price_bronze_usd: bronze,
      price_silver_usd: silver,
      price_gold_usd: gold,
      price_platinum_usd: platinum,
      unit_cost: unitCost,
      cost_currency: costCurrency,
      facility,
      linked_product_id: v.linked_product_id?.trim() || null,
      mockup_label: (v.mockup_label || `${widthIn}" x ${heightIn}"`).trim(),
    });

    return NextResponse.json({
      ok: true,
      variant: saved,
      variants: getCatalogVariants(),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "Variant operation failed.") },
      { status: 500 }
    );
  }
}
