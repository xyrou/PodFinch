import type {
  CatalogVariantRecord,
  ChannelMappingRecord,
  ProductRecord,
  SkuMatchStatus,
} from "./db";
import type {
  CostCurrency,
  FacilityCode,
  MaterialCode,
  MerchantTier,
  ProductType,
} from "./pricing";

export interface MatchLineItemInput {
  orderedSku?: string;
  externalListingId?: string;
  itemTitle?: string;
  variationText?: string;
}

export interface VariationHints {
  widthIn?: number;
  heightIn?: number;
  isSample: boolean;
  material?: MaterialCode;
  productType?: ProductType;
}

export interface MatchLineItemResult {
  status: SkuMatchStatus;
  matchedBy: string;
  productId: string;
  variantSku: string | null;
  productType: ProductType;
  material: MaterialCode;
  widthIn: number;
  heightIn: number;
  isSample: boolean;
  unitCost: number;
  costCurrency: CostCurrency;
  facility: FacilityCode;
  suggestedProductId?: string;
  suggestedVariantSku?: string | null;
  confidence: number;
}

export function normalizeSku(raw: string | null | undefined): string {
  return (raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "-");
}

export function normalizeListingTitle(raw: string | null | undefined): string {
  return (raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function parseAliases(rawAliases?: string): string[] {
  if (!rawAliases) return [];
  try {
    const parsed = JSON.parse(rawAliases);
    if (Array.isArray(parsed)) {
      return parsed.map((v) => normalizeSku(String(v))).filter(Boolean);
    }
  } catch {
    return rawAliases
      .split(",")
      .map((s) => normalizeSku(s))
      .filter(Boolean);
  }
  return [];
}

/**
 * Normalizes LogicaPod `lp_*` prefix to PodFinch `pf_*` alias equivalence as well
 * so external SKUs using either prefix match the same base variant transparently.
 */
function expandSkuEquivalents(normSku: string): string[] {
  const out = new Set<string>([normSku]);
  if (normSku.startsWith("LP_") || normSku.startsWith("LP-")) {
    out.add(`PF_${normSku.slice(3)}`);
  }
  if (normSku.startsWith("PF_") || normSku.startsWith("PF-")) {
    out.add(`LP_${normSku.slice(3)}`);
  }
  return Array.from(out);
}

export function parseVariationHints(text: string): VariationHints {
  const cleaned = text || "";
  const isSample = /\bsample\b/i.test(cleaned);

  let widthIn: number | undefined;
  let heightIn: number | undefined;
  const dimMatch = cleaned.match(/(\d{1,3}(?:\.\d+)?)\s*["”']?\s*[xX×*]\s*(\d{1,3}(?:\.\d+)?)/);
  if (dimMatch) {
    const w = parseFloat(dimMatch[1]);
    const h = parseFloat(dimMatch[2]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      widthIn = w;
      heightIn = h;
    }
  } else {
    const singleIn = cleaned.match(/\b(\d{2})\s*(?:in|inch|inches|")\b/i);
    if (singleIn) {
      const w = parseFloat(singleIn[1]);
      if (Number.isFinite(w) && w >= 10) {
        widthIn = w;
      }
    }
  }

  let productType: ProductType | undefined;
  if (/wood|wwd|mdf|sign|name\s*sign/i.test(cleaned)) {
    productType = "WOOD_SIGN";
  } else if (/sticker|decal|cutcontour/i.test(cleaned)) {
    productType = "STICKER";
  } else if (/poster|print\s*art/i.test(cleaned)) {
    productType = "POSTER";
  } else if (/seamless|roll\b/i.test(cleaned)) {
    productType = "SEAMLESS_ROLL";
  } else if (/mural|wallpaper/i.test(cleaned)) {
    productType = "WALL_MURAL";
  }

  let material: MaterialCode | undefined;
  if (productType === "WOOD_SIGN") material = "mdf_6mm";
  else if (productType === "STICKER") material = "vinyl_sticker";
  else if (productType === "POSTER") material = "archival_poster";
  else if (/3m|smooth\s*vinyl|vinyl/i.test(cleaned)) material = "3m_vinyl";
  else if (/nonwoven|traditional|textile|paste/i.test(cleaned)) material = "traditional_nonwoven";
  else if (/peel|canvas|stick/i.test(cleaned)) material = "textured_peel_stick";

  return { widthIn, heightIn, isSample, material, productType };
}

export function resolveVariantPriceForTier(
  variant: CatalogVariantRecord,
  tier: MerchantTier = "BRONZE"
): number {
  switch (tier) {
    case "SILVER":
      return variant.price_silver_usd;
    case "GOLD":
      return variant.price_gold_usd;
    case "PLATINUM":
      return variant.price_platinum_usd;
    default:
      return variant.price_bronze_usd;
  }
}

function buildResultFromVariant(
  variant: CatalogVariantRecord,
  products: ProductRecord[],
  status: SkuMatchStatus,
  matchedBy: string,
  hints: VariationHints,
  confidence: number
): MatchLineItemResult {
  const linkedProduct =
    (variant.linked_product_id
      ? products.find((p) => p.id === variant.linked_product_id)
      : undefined) ??
    products.find((p) => p.product_type === variant.product_type);

  return {
    status,
    matchedBy,
    productId: linkedProduct?.id ?? "",
    variantSku: variant.sku,
    productType: variant.product_type,
    material: hints.material ?? variant.material,
    widthIn: hints.widthIn ?? variant.width_in,
    heightIn: hints.heightIn ?? variant.height_in,
    isSample: hints.isSample || variant.is_sample === 1,
    unitCost: variant.unit_cost,
    costCurrency: variant.cost_currency,
    facility: variant.facility,
    confidence,
  };
}

function buildResultFromProduct(
  product: ProductRecord,
  variants: CatalogVariantRecord[],
  status: SkuMatchStatus,
  matchedBy: string,
  hints: VariationHints,
  confidence: number,
  explicitVariantSku?: string | null
): MatchLineItemResult {
  const isSample = hints.isSample;
  const matchedVariant =
    (explicitVariantSku
      ? variants.find((v) => normalizeSku(v.sku) === normalizeSku(explicitVariantSku))
      : undefined) ??
    variants.find(
      (v) =>
        v.product_type === product.product_type &&
        v.is_sample === (isSample ? 1 : 0) &&
        (!hints.widthIn || Math.abs(v.width_in - hints.widthIn) <= 2)
    );

  const facility: FacilityCode =
    matchedVariant?.facility ??
    (product.product_type === "WOOD_SIGN" ? "TURKEY_MDF" : "HOUSTON_US");
  const costCurrency: CostCurrency =
    matchedVariant?.cost_currency ??
    (product.product_type === "WOOD_SIGN" ? "TRY" : "USD");

  return {
    status,
    matchedBy,
    productId: product.id,
    variantSku: matchedVariant?.sku ?? null,
    productType: hints.productType ?? product.product_type,
    material:
      hints.material ??
      matchedVariant?.material ??
      (product.product_type === "WOOD_SIGN"
        ? "mdf_6mm"
        : product.product_type === "STICKER"
          ? "vinyl_sticker"
          : product.product_type === "POSTER"
            ? "archival_poster"
            : "textured_peel_stick"),
    widthIn: isSample
      ? 20
      : hints.widthIn ?? matchedVariant?.width_in ?? product.default_w_in,
    heightIn: isSample
      ? 15
      : hints.heightIn ?? matchedVariant?.height_in ?? product.default_h_in,
    isSample,
    unitCost: matchedVariant?.unit_cost ?? 0,
    costCurrency,
    facility,
    confidence,
  };
}

function scoreTitleSimilarity(titleNorm: string, product: ProductRecord): number {
  if (!titleNorm) return 0;
  const slugWords = product.slug.toLowerCase().split(/[-_]+/).filter((w) => w.length >= 3);
  const titleWords = normalizeListingTitle(product.title)
    .split(" ")
    .filter((w) => w.length >= 3);
  const hayTokens = new Set(titleNorm.split(" ").filter((w) => w.length >= 3));
  const targetTokens = Array.from(new Set([...slugWords, ...titleWords]));
  if (targetTokens.length === 0) return 0;

  let hits = 0;
  for (const tok of targetTokens) {
    if (hayTokens.has(tok) || titleNorm.includes(tok)) {
      hits++;
    }
  }
  return hits / targetTokens.length;
}

/**
 * 6-Tier Product & Variant Matching Engine:
 * 1. EXACT (Variant SKU / Product SKU / Alias / Channel SKU Mapping)
 * 2. PREFIX (Variant SKU prefix e.g. `pf_wwd46x30-MARLEY` or `PF-MURAL-BAROQUE-92X64`)
 * 3. LISTING_MAP (Remembered Etsy/Marketplace Listing ID -> works with blank Etsy SKU)
 * 4. TITLE_MAP (Remembered normalized Title + Variation mapping)
 * 5. SUGGESTED (Best-guess similarity for first-time SKU-less orders -> stays locked until confirmed)
 * 6. UNMATCHED (Never silently picks products[0]; locks production until linked)
 */
export function matchOrderLineItem(
  input: MatchLineItemInput,
  ctx: {
    products: ProductRecord[];
    variants: CatalogVariantRecord[];
    mappings: ChannelMappingRecord[];
  }
): MatchLineItemResult {
  const { products, variants, mappings } = ctx;
  const normSku = normalizeSku(input.orderedSku);
  const listingId = (input.externalListingId ?? "").trim();
  const titleText = (input.itemTitle ?? "").trim();
  const variationText = (input.variationText ?? "").trim();
  const combinedText = `${normSku} ${titleText} ${variationText}`.trim();
  const hints = parseVariationHints(combinedText);

  // Tier 1: EXACT match against variants, products.sku, products.sku_aliases, or SKU channel mappings
  if (normSku) {
    const skuCandidates = expandSkuEquivalents(normSku);

    for (const candidate of skuCandidates) {
      const exactVariant = variants.find((v) => normalizeSku(v.sku) === candidate);
      if (exactVariant) {
        return buildResultFromVariant(
          exactVariant,
          products,
          "EXACT",
          `Variant SKU (${exactVariant.sku})`,
          hints,
          1.0
        );
      }

      const exactProd = products.find(
        (p) => normalizeSku(p.sku) === candidate
      );
      if (exactProd) {
        return buildResultFromProduct(
          exactProd,
          variants,
          "EXACT",
          `Product SKU (${exactProd.sku})`,
          hints,
          1.0
        );
      }

      const aliasProd = products.find((p) =>
        parseAliases(p.sku_aliases).includes(candidate)
      );
      if (aliasProd) {
        return buildResultFromProduct(
          aliasProd,
          variants,
          "ALIAS",
          `Product SKU Alias (${normSku})`,
          hints,
          0.98
        );
      }

      const skuMap = mappings.find(
        (m) => m.match_type === "SKU" && normalizeSku(m.match_key) === candidate
      );
      if (skuMap) {
        const mp = products.find((p) => p.id === skuMap.product_id);
        if (mp) {
          return buildResultFromProduct(
            mp,
            variants,
            "EXACT",
            `Saved SKU Mapping (${normSku})`,
            hints,
            0.99,
            skuMap.variant_sku
          );
        }
      }
    }

    // Tier 2: PREFIX match (longest base SKU prefix e.g. pf_wwd46x30-MARLEY or PF-MURAL-BAROQUE-92X64-3M)
    const sortedVariants = [...variants].sort(
      (a, b) => normalizeSku(b.sku).length - normalizeSku(a.sku).length
    );
    for (const v of sortedVariants) {
      const vNorm = normalizeSku(v.sku);
      for (const candidate of skuCandidates) {
        if (
          vNorm.length >= 4 &&
          (candidate.startsWith(`${vNorm}-`) || candidate.startsWith(`${vNorm}_`))
        ) {
          return buildResultFromVariant(
            v,
            products,
            "PREFIX",
            `Variant SKU Prefix (${v.sku})`,
            hints,
            0.94
          );
        }
      }
    }

    const sortedProds = [...products].sort(
      (a, b) => normalizeSku(b.sku).length - normalizeSku(a.sku).length
    );
    for (const p of sortedProds) {
      const pSku = normalizeSku(p.sku);
      if (
        pSku.length >= 4 &&
        (normSku.startsWith(`${pSku}-`) || normSku.startsWith(`${pSku}_`))
      ) {
        return buildResultFromProduct(
          p,
          variants,
          "PREFIX",
          `Product SKU Prefix (${pSku})`,
          hints,
          0.92
        );
      }
    }
  }

  // Tier 3: Persistent Etsy / Marketplace Listing ID map (works even when SKU is blank!)
  if (listingId) {
    const lidMap = mappings.find(
      (m) => m.match_type === "LISTING_ID" && m.match_key.trim() === listingId
    );
    if (lidMap) {
      const mp = products.find((p) => p.id === lidMap.product_id);
      if (mp) {
        return buildResultFromProduct(
          mp,
          variants,
          "LISTING_MAP",
          `Saved Etsy Listing ID (#${listingId})`,
          hints,
          0.97,
          lidMap.variant_sku
        );
      }
    }
  }

  // Tier 4: Persistent Normalized Listing Title (+ optional variation) map
  const normFullTitle = normalizeListingTitle(`${titleText} ${variationText}`);
  const normShortTitle = normalizeListingTitle(titleText);
  if (normFullTitle || normShortTitle) {
    const titleMap = mappings.find(
      (m) =>
        m.match_type === "TITLE_VARIATION" &&
        (m.match_key === normFullTitle || m.match_key === normShortTitle)
    );
    if (titleMap) {
      const mp = products.find((p) => p.id === titleMap.product_id);
      if (mp) {
        return buildResultFromProduct(
          mp,
          variants,
          "TITLE_MAP",
          `Saved Title Mapping`,
          hints,
          0.93,
          titleMap.variant_sku
        );
      }
    }
  }

  // Tier 5: SUGGESTED (Title similarity or embedded SKU inside title, or clear size/variant match)
  let bestProd: ProductRecord | null = null;
  let bestScore = 0;

  if (normShortTitle) {
    for (const p of products) {
      const slugMatch = normShortTitle.includes(
        normalizeListingTitle(p.slug)
      )
        ? 0.9
        : 0;
      const tokScore = scoreTitleSimilarity(normShortTitle, p);
      const s = Math.max(slugMatch, tokScore);
      if (s > bestScore) {
        bestScore = s;
        bestProd = p;
      }
    }
  }

  const hintVariant = variants.find(
    (v) =>
      (!hints.productType || v.product_type === hints.productType) &&
      (!hints.widthIn || Math.abs(v.width_in - hints.widthIn) <= 1) &&
      (!hints.isSample || v.is_sample === 1) &&
      (Boolean(hints.widthIn) || hints.isSample)
  );

  if (bestProd && bestScore >= 0.4) {
    return {
      status: "SUGGESTED",
      matchedBy: `Suggested match (${Math.round(bestScore * 100)}% title overlap)`,
      productId: "",
      variantSku: null,
      productType: hints.productType ?? bestProd.product_type,
      material: hints.material ?? hintVariant?.material ?? "textured_peel_stick",
      widthIn: hints.isSample ? 20 : hints.widthIn ?? bestProd.default_w_in,
      heightIn: hints.isSample ? 15 : hints.heightIn ?? bestProd.default_h_in,
      isSample: hints.isSample,
      unitCost: hintVariant?.unit_cost ?? 0,
      costCurrency: hintVariant?.cost_currency ?? "USD",
      facility:
        hintVariant?.facility ??
        (bestProd.product_type === "WOOD_SIGN" ? "TURKEY_MDF" : "HOUSTON_US"),
      suggestedProductId: bestProd.id,
      suggestedVariantSku: hintVariant?.sku ?? null,
      confidence: Number(bestScore.toFixed(2)),
    };
  }

  // Tier 6: UNMATCHED — never silently defaults to products[0]; locks production until linked!
  return {
    status: "UNMATCHED",
    matchedBy: normSku
      ? `Unknown SKU '${normSku}'`
      : listingId
        ? `Unmapped Listing #${listingId} (No SKU)`
        : "Missing SKU & unrecognized listing title",
    productId: "",
    variantSku: hintVariant?.sku ?? null,
    productType: hints.productType ?? "WALL_MURAL",
    material: hints.material ?? "textured_peel_stick",
    widthIn: hints.isSample ? 20 : hints.widthIn ?? 92,
    heightIn: hints.isSample ? 15 : hints.heightIn ?? 64,
    isSample: hints.isSample,
    unitCost: hintVariant?.unit_cost ?? 0,
    costCurrency: hintVariant?.cost_currency ?? "USD",
    facility:
      hintVariant?.facility ??
      (hints.productType === "WOOD_SIGN" ? "TURKEY_MDF" : "HOUSTON_US"),
    suggestedVariantSku: hintVariant?.sku ?? null,
    confidence: 0,
  };
}
