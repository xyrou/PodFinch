export type ProductType =
  | "SEAMLESS_ROLL"
  | "WALL_MURAL"
  | "WOOD_SIGN"
  | "STICKER"
  | "POSTER";

export type CatalogCategory =
  | "WALLPAPER"
  | "WOOD_WALL_DECOR"
  | "STICKER"
  | "POSTER";

export type MaterialCode =
  | "traditional_nonwoven"
  | "3m_vinyl"
  | "textured_peel_stick"
  | "mdf_6mm"
  | "vinyl_sticker"
  | "archival_poster";

export interface MaterialOption {
  code: MaterialCode;
  name: string;
  receiptLabel: string;
  application: string;
  description: string;
  multiplier: number;
}

export const WALLPAPER_MATERIALS: MaterialOption[] = [
  {
    code: "traditional_nonwoven",
    name: "Traditional Textile",
    receiptLabel: "Traditional Textile",
    application: 'Paste Required (Nonwoven Textile Backing · 23" Net / 24" Roll)',
    description:
      "Luxury woven textile surface with a nonwoven backing; traditional wallpaper paste required.",
    multiplier: 1.0,
  },
  {
    code: "3m_vinyl",
    name: "3M Smooth Vinyl",
    receiptLabel: "3M Smooth Vinyl",
    application:
      "Peel & Stick (3M™ Scotchcal™ Self-Adhesive with Air-Release Channels)",
    description:
      "Smooth self-adhesive 3M vinyl with air-release channels for bubble-free installation.",
    multiplier: 1.12,
  },
  {
    code: "textured_peel_stick",
    name: "Peel & Stick Canvas",
    receiptLabel: "Peel & Stick Canvas",
    application: "Peel & Stick (Repositionable Heavyweight Textured Canvas)",
    description:
      "Textured self-adhesive canvas fabric surface that can be repositioned during installation.",
    multiplier: 1.18,
  },
];

export interface CogsConfig {
  wallpaperSqFtCostUsd: number;
  woodSignBaseCostUsd: number;
  woodSignPerWidthInUsd: number;
  stickerSqFtCostUsd: number;
  posterSqFtCostUsd: number;
  sampleFlatCostUsd: number;
  avgShippingCostUsd: number;
  stripeFeePercent: number;
  stripeFeeFixedUsd: number;
  usdTryRate: number;
}

export type MerchantTier = "BRONZE" | "SILVER" | "GOLD" | "PLATINUM";
export type CostCurrency = "USD" | "TRY";
export type FacilityCode = "HOUSTON_US" | "TURKEY_MDF";

export const DEFAULT_COGS_CONFIG: CogsConfig = {
  wallpaperSqFtCostUsd: 1.45,
  woodSignBaseCostUsd: 14.0,
  woodSignPerWidthInUsd: 0.35,
  stickerSqFtCostUsd: 1.85,
  posterSqFtCostUsd: 1.35,
  sampleFlatCostUsd: 4.5,
  avgShippingCostUsd: 8.5,
  stripeFeePercent: 2.9,
  stripeFeeFixedUsd: 0.3,
  usdTryRate: 36.0,
};

export interface PricingFormulaConfig {
  baseSqFtRateUsd: number;
  samplePriceUsd: number;
  discountPercent: number;
  materialMultipliers: Record<MaterialCode, number>;
  woodSignTiers: { widthIn: number; listPriceUsd: number }[];
  cogs?: Partial<CogsConfig>;
}

export const DEFAULT_PRICING_CONFIG: PricingFormulaConfig = {
  baseSqFtRateUsd: 6.8,
  samplePriceUsd: 19.0,
  discountPercent: 25,
  materialMultipliers: {
    traditional_nonwoven: 1.0,
    "3m_vinyl": 1.12,
    textured_peel_stick: 1.18,
    mdf_6mm: 1.0,
    vinyl_sticker: 1.0,
    archival_poster: 1.0,
  },
  woodSignTiers: [
    { widthIn: 12, listPriceUsd: 58.0 },
    { widthIn: 18, listPriceUsd: 86.0 },
    { widthIn: 24, listPriceUsd: 114.0 },
    { widthIn: 30, listPriceUsd: 146.0 },
    { widthIn: 36, listPriceUsd: 178.0 },
    { widthIn: 42, listPriceUsd: 212.0 },
    { widthIn: 46, listPriceUsd: 245.0 },
  ],
};

export interface WallCalculationResult {
  enteredWidthIn: number;
  enteredHeightIn: number;
  rollsRequired: number;
  productionWidthIn: number;
  productionHeightIn: number;
  physicalPanelWidthIn: number;
  usablePanelWidthIn: number;
  overlapIn: number;
  extraMarginWidthIn: number;
  totalSqFt: number;
  isSample: boolean;
  quantityUnitLabel: string;
  stampSizeText: string;
  sizeOptionsText: string;
  listPriceUsd: number;
  salePriceUsd: number;
  discountPercent: number;
}

/**
 * Calculates the 23"-multiple production width, roll count, and formula price
 * per LogicaPod PDF rules (Pages 4, 6, 7, 8):
 * - Customer can enter any width (e.g., 90") -> rounded up to nearest multiple of 23" (e.g., 4 rolls = 92"W).
 * - Seamless: Quantity 1 = 1 roll (23" usable width, 24" physical panel with 1" overlap).
 * - Mural: Quantity 1 = 1 complete mural set in selected 23"-multiple width x height.
 */
export function calculateWallpaperOrder(params: {
  productType: "SEAMLESS_ROLL" | "WALL_MURAL";
  enteredWidthIn: number;
  enteredHeightIn: number;
  material: MaterialCode;
  isSample?: boolean;
  config?: PricingFormulaConfig;
}): WallCalculationResult {
  const cfg = params.config ?? DEFAULT_PRICING_CONFIG;
  const isSample = Boolean(params.isSample);

  if (isSample) {
    const listPrice = Number(
      (cfg.samplePriceUsd / (1 - cfg.discountPercent / 100)).toFixed(2)
    );
    return {
      enteredWidthIn: 20,
      enteredHeightIn: 15,
      rollsRequired: 1,
      productionWidthIn: 20,
      productionHeightIn: 15,
      physicalPanelWidthIn: 20,
      usablePanelWidthIn: 20,
      overlapIn: 0,
      extraMarginWidthIn: 0,
      totalSqFt: Number(((20 * 15) / 144).toFixed(2)),
      isSample: true,
      quantityUnitLabel: '1 Sample (20" × 15" / 50.8 × 38.1 cm - No tool set)',
      stampSizeText: "Sample",
      sizeOptionsText: 'Sample 20"x15" (50.8x38.1 cm)',
      listPriceUsd: listPrice,
      salePriceUsd: cfg.samplePriceUsd,
      discountPercent: cfg.discountPercent,
    };
  }

  const cleanW = Math.max(
    23,
    Math.min(500, Math.round(params.enteredWidthIn * 10) / 10)
  );
  const cleanH = Math.max(
    24,
    Math.min(240, Math.round(params.enteredHeightIn * 10) / 10)
  );

  const rollsRequired = Math.max(1, Math.ceil(cleanW / 23));
  const productionWidthIn = rollsRequired * 23;
  const productionHeightIn = Math.ceil(cleanH);
  const extraMarginWidthIn = Number((productionWidthIn - cleanW).toFixed(1));

  const totalSqFt = Number(
    ((productionWidthIn * productionHeightIn) / 144).toFixed(2)
  );
  const matMult = cfg.materialMultipliers[params.material] ?? 1.0;

  const rawListPrice = totalSqFt * cfg.baseSqFtRateUsd * matMult;
  const listPriceUsd = Math.round(rawListPrice);
  const salePriceUsd = Number(
    (listPriceUsd * (1 - cfg.discountPercent / 100)).toFixed(2)
  );

  const cmW = Math.round(productionWidthIn * 2.54);
  const cmH = Math.round(productionHeightIn * 2.54);

  const stampSizeText = `${productionWidthIn}"x${productionHeightIn}"`;
  const sizeOptionsText =
    extraMarginWidthIn > 0
      ? `${productionWidthIn}"x${productionHeightIn}" (${cmW}x${cmH} cm) [Wall: ${cleanW}"x${cleanH}" · ${rollsRequired} panels]`
      : `${productionWidthIn}"x${productionHeightIn}" (${cmW}x${cmH} cm) [${rollsRequired} panels]`;

  const quantityUnitLabel =
    params.productType === "WALL_MURAL"
      ? `Quantity 1 = Complete Mural (${productionWidthIn}"W × ${productionHeightIn}"H in ${rollsRequired} numbered panels)`
      : `${rollsRequired} Rolls × (23"W × ${productionHeightIn}"H net coverage = ${productionWidthIn}"W total)`;

  return {
    enteredWidthIn: cleanW,
    enteredHeightIn: cleanH,
    rollsRequired,
    productionWidthIn,
    productionHeightIn,
    physicalPanelWidthIn: 24,
    usablePanelWidthIn: 23,
    overlapIn: 1,
    extraMarginWidthIn,
    totalSqFt,
    isSample: false,
    quantityUnitLabel,
    stampSizeText,
    sizeOptionsText,
    listPriceUsd,
    salePriceUsd,
    discountPercent: cfg.discountPercent,
  };
}

/**
 * Calculates Wood Sign (6mm MDF) price and enforces max 30" x 46" bounding box rule (PDF 1 Pages 19-20).
 */
export function calculateWoodSignOrder(params: {
  widthIn: number;
  aspectRatio?: number; // width / height, e.g., 1.6
  config?: PricingFormulaConfig;
}) {
  const cfg = params.config ?? DEFAULT_PRICING_CONFIG;
  const ratio = params.aspectRatio ?? 1.6;
  const widthIn = Math.max(12, Math.min(46, Math.round(params.widthIn)));
  const heightIn = Number((widthIn / ratio).toFixed(1));

  const shortSide = Math.min(widthIn, heightIn);
  const longSide = Math.max(widthIn, heightIn);
  const fitsShippingBox = shortSide <= 30 && longSide <= 46;

  const tier =
    cfg.woodSignTiers.find((t) => t.widthIn >= widthIn) ??
    cfg.woodSignTiers[cfg.woodSignTiers.length - 1];

  const listPriceUsd = tier.listPriceUsd;
  const salePriceUsd = Number(
    (listPriceUsd * (1 - cfg.discountPercent / 100)).toFixed(2)
  );

  const cmW = (widthIn * 2.54).toFixed(1);
  const cmH = (heightIn * 2.54).toFixed(1);

  return {
    widthIn,
    heightIn,
    fitsShippingBox,
    listPriceUsd,
    salePriceUsd,
    discountPercent: cfg.discountPercent,
    stampSizeText: `${widthIn}"x${heightIn}"`,
    sizeOptionsText: `${widthIn}"W × ${heightIn}"H (${cmW} × ${cmH} cm) · 6mm Wood Wall Decor`,
  };
}

/**
 * Calculates sq.ft-based pricing for Sticker and Poster products.
 */
export function calculateStickerOrPosterOrder(params: {
  productType: "STICKER" | "POSTER";
  widthIn: number;
  heightIn: number;
  config?: PricingFormulaConfig;
}) {
  const cfg = params.config ?? DEFAULT_PRICING_CONFIG;
  const widthIn = Math.max(2, Math.min(60, Math.round(params.widthIn * 10) / 10));
  const heightIn = Math.max(2, Math.min(60, Math.round(params.heightIn * 10) / 10));
  const totalSqFt = Number(((widthIn * heightIn) / 144).toFixed(2));

  const ratePerSqFt = params.productType === "STICKER" ? 12.0 : 9.5;
  const minSalePrice = params.productType === "STICKER" ? 18.0 : 24.0;

  const rawList = Math.max(
    minSalePrice / Math.max(0.2, 1 - cfg.discountPercent / 100),
    totalSqFt * ratePerSqFt
  );
  const listPriceUsd = Math.round(rawList);
  const salePriceUsd = Number(
    Math.max(
      minSalePrice,
      listPriceUsd * (1 - cfg.discountPercent / 100)
    ).toFixed(2)
  );

  const cmW = (widthIn * 2.54).toFixed(1);
  const cmH = (heightIn * 2.54).toFixed(1);
  const materialLabel =
    params.productType === "STICKER"
      ? "Custom Vinyl Sticker"
      : "Fine Art Poster";

  return {
    widthIn,
    heightIn,
    totalSqFt,
    listPriceUsd,
    salePriceUsd,
    discountPercent: cfg.discountPercent,
    stampSizeText: `${widthIn}"x${heightIn}"`,
    sizeOptionsText: `${widthIn}"W × ${heightIn}"H (${cmW} × ${cmH} cm) · ${materialLabel}`,
  };
}

export const HP_LATEX_CERTIFICATION_TEXT =
  "Printed with water-based HP Latex inks that are UL GREENGUARD Gold certified for low chemical emissions and UL ECOLOGO certified. These certifications apply to the inks.";

export interface OrderProfitInput {
  total_usd: number;
  product_type: ProductType;
  prod_w_in: number;
  prod_h_in: number;
  quantity: number;
  is_sample: number;
}

export interface OrderProfitBreakdown {
  revenueUsd: number;
  materialCostUsd: number;
  shippingCostUsd: number;
  stripeFeeUsd: number;
  totalCostUsd: number;
  netProfitUsd: number;
  marginPercent: number;
  isReprint: boolean;
}

export function validatePricingConfig(
  raw: unknown
): { ok: true; value: PricingFormulaConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Invalid pricingConfig object." };
  }
  const input = raw as Record<string, unknown>;

  const baseSqFtRateUsd = Number(input.baseSqFtRateUsd);
  const samplePriceUsd = Number(input.samplePriceUsd);
  const discountPercent = Number(input.discountPercent);

  if (!Number.isFinite(baseSqFtRateUsd) || baseSqFtRateUsd <= 0 || baseSqFtRateUsd > 500) {
    return { ok: false, error: "baseSqFtRateUsd must be a finite positive number." };
  }
  if (!Number.isFinite(samplePriceUsd) || samplePriceUsd < 0 || samplePriceUsd > 500) {
    return { ok: false, error: "samplePriceUsd must be finite and >= 0." };
  }
  if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 90) {
    return { ok: false, error: "discountPercent must be between 0 and 90." };
  }

  const rawMults = input.materialMultipliers;
  if (!rawMults || typeof rawMults !== "object" || Array.isArray(rawMults)) {
    return { ok: false, error: "Invalid materialMultipliers object." };
  }
  const mergedMults: Record<MaterialCode, number> = {
    ...DEFAULT_PRICING_CONFIG.materialMultipliers,
  };
  for (const key of Object.keys(DEFAULT_PRICING_CONFIG.materialMultipliers) as MaterialCode[]) {
    const rawVal = (rawMults as Record<string, unknown>)[key];
    if (rawVal === undefined) continue;
    const num = Number(rawVal);
    if (!Number.isFinite(num) || num <= 0 || num > 20) {
      return { ok: false, error: `Material multiplier '${key}' must be a finite positive number.` };
    }
    mergedMults[key] = num;
  }

  if (!Array.isArray(input.woodSignTiers) || input.woodSignTiers.length === 0) {
    return { ok: false, error: "woodSignTiers must be a non-empty array." };
  }
  const cleanTiers: { widthIn: number; listPriceUsd: number }[] = [];
  for (const item of input.woodSignTiers) {
    if (!item || typeof item !== "object") {
      return { ok: false, error: "Each woodSignTier must be an object." };
    }
    const tierObj = item as Record<string, unknown>;
    const widthIn = Number(tierObj.widthIn);
    const listPriceUsd = Number(tierObj.listPriceUsd);
    if (!Number.isFinite(widthIn) || widthIn <= 0 || widthIn > 120) {
      return { ok: false, error: "Wood sign tier widthIn must be a finite positive number." };
    }
    if (!Number.isFinite(listPriceUsd) || listPriceUsd <= 0 || listPriceUsd > 10000) {
      return { ok: false, error: "Wood sign tier listPriceUsd must be a finite positive number." };
    }
    cleanTiers.push({ widthIn, listPriceUsd });
  }

  const mergedCogs: CogsConfig = { ...DEFAULT_COGS_CONFIG };
  if (input.cogs !== undefined) {
    if (!input.cogs || typeof input.cogs !== "object" || Array.isArray(input.cogs)) {
      return { ok: false, error: "Invalid cogs configuration object." };
    }
    const cogsIn = input.cogs as Record<string, unknown>;
    for (const key of Object.keys(DEFAULT_COGS_CONFIG) as (keyof CogsConfig)[]) {
      const val = cogsIn[key];
      if (val === undefined) continue;
      const num = Number(val);
      if (!Number.isFinite(num) || num < 0 || num > 10000) {
        return { ok: false, error: `COGS field '${key}' must be a non-negative finite number.` };
      }
      if (key === "stripeFeePercent" && num > 50) {
        return { ok: false, error: "stripeFeePercent must be between 0 and 50." };
      }
      if (key === "usdTryRate" && (num <= 0 || num > 1000)) {
        return { ok: false, error: "usdTryRate must be between 0.01 and 1000." };
      }
      mergedCogs[key] = num;
    }
  }

  return {
    ok: true,
    value: {
      baseSqFtRateUsd,
      samplePriceUsd,
      discountPercent,
      materialMultipliers: mergedMults,
      woodSignTiers: cleanTiers,
      cogs: mergedCogs,
    },
  };
}

export function calculateOrderProfit(
  order: OrderProfitInput,
  pricingConfig?: PricingFormulaConfig,
  options?: {
    explicitItemsCostUsd?: number;
    shipmentCount?: number;
  }
): OrderProfitBreakdown {
  const cogs: CogsConfig = {
    ...DEFAULT_COGS_CONFIG,
    ...(pricingConfig?.cogs ?? {}),
  };
  const rawTotal = Number(order.total_usd) || 0;
  const isReprint = rawTotal <= 0;
  const revenueUsd = Number(Math.max(0, rawTotal).toFixed(2));
  const qty = Math.max(1, Number(order.quantity) || 1);
  const prodW = Math.max(1, Number(order.prod_w_in) || 12);
  const prodH = Math.max(1, Number(order.prod_h_in) || 12);
  const sqFt = Math.max(0.25, (prodW * prodH) / 144);

  let unitMaterialUsd = 0;
  if (order.is_sample === 1) {
    unitMaterialUsd = cogs.sampleFlatCostUsd;
  } else if (
    order.product_type === "SEAMLESS_ROLL" ||
    order.product_type === "WALL_MURAL"
  ) {
    unitMaterialUsd = sqFt * cogs.wallpaperSqFtCostUsd;
  } else if (order.product_type === "WOOD_SIGN") {
    unitMaterialUsd = cogs.woodSignBaseCostUsd + prodW * cogs.woodSignPerWidthInUsd;
  } else if (order.product_type === "STICKER") {
    unitMaterialUsd = sqFt * cogs.stickerSqFtCostUsd;
  } else {
    unitMaterialUsd = sqFt * cogs.posterSqFtCostUsd;
  }

  const materialCostUsd =
    options?.explicitItemsCostUsd !== undefined && options.explicitItemsCostUsd > 0
      ? Number(options.explicitItemsCostUsd.toFixed(2))
      : Number((unitMaterialUsd * qty).toFixed(2));
  const shipCount = Math.max(1, options?.shipmentCount ?? 1);
  const shippingCostUsd = Number((cogs.avgShippingCostUsd * shipCount).toFixed(2));
  const stripeFeeUsd = isReprint
    ? 0
    : Number(
        (revenueUsd * (cogs.stripeFeePercent / 100) + cogs.stripeFeeFixedUsd).toFixed(2)
      );
  const totalCostUsd = Number(
    (materialCostUsd + shippingCostUsd + stripeFeeUsd).toFixed(2)
  );
  const netProfitUsd = Number((revenueUsd - totalCostUsd).toFixed(2));
  const marginPercent =
    revenueUsd > 0 ? Number(((netProfitUsd / revenueUsd) * 100).toFixed(1)) : 0;

  return {
    revenueUsd,
    materialCostUsd,
    shippingCostUsd,
    stripeFeeUsd,
    totalCostUsd,
    netProfitUsd,
    marginPercent,
    isReprint,
  };
}
