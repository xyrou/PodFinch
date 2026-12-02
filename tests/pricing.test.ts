import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculateOrderProfit,
  calculateStickerOrPosterOrder,
  calculateWallpaperOrder,
  calculateWoodSignOrder,
  DEFAULT_PRICING_CONFIG,
  validatePricingConfig,
} from "../src/lib/pricing";

describe("Pricing & 23-inch panel calculations", () => {
  it("rounds arbitrary width up to nearest 23-inch multiple", () => {
    const res = calculateWallpaperOrder({
      productType: "WALL_MURAL",
      enteredWidthIn: 90,
      enteredHeightIn: 64,
      material: "traditional_nonwoven",
    });
    assert.equal(res.rollsRequired, 4);
    assert.equal(res.productionWidthIn, 92);
    assert.equal(res.productionHeightIn, 64);
    assert.equal(res.extraMarginWidthIn, 2);

    const exact = calculateWallpaperOrder({
      productType: "SEAMLESS_ROLL",
      enteredWidthIn: 23,
      enteredHeightIn: 96,
      material: "3m_vinyl",
    });
    assert.equal(exact.rollsRequired, 1);
    assert.equal(exact.productionWidthIn, 23);
    assert.equal(exact.extraMarginWidthIn, 0);
  });

  it("applies flat pricing for samples", () => {
    const sample = calculateWallpaperOrder({
      productType: "WALL_MURAL",
      enteredWidthIn: 115,
      enteredHeightIn: 100,
      material: "textured_peel_stick",
      isSample: true,
    });
    assert.equal(sample.isSample, true);
    assert.equal(sample.salePriceUsd, DEFAULT_PRICING_CONFIG.samplePriceUsd);
    assert.equal(sample.productionWidthIn, 20);
    assert.equal(sample.productionHeightIn, 15);
  });

  it("checks 30x46 inch shipping box bounds on wood signs", () => {
    const fits = calculateWoodSignOrder({
      widthIn: 24,
      aspectRatio: 1.6,
    });
    assert.equal(fits.fitsShippingBox, true);

    const tooTall = calculateWoodSignOrder({
      widthIn: 46,
      aspectRatio: 1.2, // height = 38.3" > 30"
    });
    assert.equal(tooTall.fitsShippingBox, false);
  });

  it("enforces minimum sale prices on small stickers and posters", () => {
    const sticker = calculateStickerOrPosterOrder({
      productType: "STICKER",
      widthIn: 3,
      heightIn: 3,
    });
    assert.equal(sticker.salePriceUsd, 18);

    const poster = calculateStickerOrPosterOrder({
      productType: "POSTER",
      widthIn: 8,
      heightIn: 10,
    });
    assert.equal(poster.salePriceUsd, 24);
  });

  it("rejects negative or NaN COGS values in validatePricingConfig", () => {
    const neg = validatePricingConfig({
      ...DEFAULT_PRICING_CONFIG,
      cogs: { wallpaperSqFtCostUsd: -1 },
    });
    assert.equal(neg.ok, false);

    const nanVal = validatePricingConfig({
      ...DEFAULT_PRICING_CONFIG,
      cogs: { avgShippingCostUsd: Number.NaN },
    });
    assert.equal(nanVal.ok, false);

    const valid = validatePricingConfig(DEFAULT_PRICING_CONFIG);
    assert.equal(valid.ok, true);
  });

  it("calculates COGS profit on paid orders and handles $0 reprints", () => {
    const paid = calculateOrderProfit(
      {
        total_usd: 220,
        product_type: "WALL_MURAL",
        prod_w_in: 92,
        prod_h_in: 64,
        quantity: 1,
        is_sample: 0,
      },
      DEFAULT_PRICING_CONFIG
    );
    assert.equal(paid.isReprint, false);
    assert.equal(paid.revenueUsd, 220);
    assert.ok(paid.materialCostUsd > 0);
    assert.ok(paid.stripeFeeUsd > 0);
    assert.ok(paid.netProfitUsd > 0);

    const reprint = calculateOrderProfit(
      {
        total_usd: 0,
        product_type: "WOOD_SIGN",
        prod_w_in: 18,
        prod_h_in: 11,
        quantity: 1,
        is_sample: 0,
      },
      DEFAULT_PRICING_CONFIG
    );
    assert.equal(reprint.isReprint, true);
    assert.equal(reprint.stripeFeeUsd, 0);
    assert.ok(reprint.netProfitUsd < 0);
    assert.equal(reprint.marginPercent, 0);
  });
});
