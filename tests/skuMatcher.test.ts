import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type {
  CatalogVariantRecord,
  ChannelMappingRecord,
  ProductRecord,
} from "../src/lib/db";
import { calculateOrderProfit, DEFAULT_PRICING_CONFIG } from "../src/lib/pricing";
import { matchOrderLineItem } from "../src/lib/skuMatcher";

const MOCK_PRODUCTS: ProductRecord[] = [
  {
    id: "prod-mural-baroque",
    slug: "mural-italian-baroque",
    title: "Italian Baroque Trompe L'oeil Wall Mural",
    subtitle: "Wallpaper",
    product_type: "WALL_MURAL",
    preview_url: "/catalog/mural-italian-baroque.jpg",
    master_path: "/tmp/baroque.tif",
    repeat_in: 0,
    aspect_ratio: 1.333,
    default_w_in: 92,
    default_h_in: 64,
    tags: "[]",
    ai_disclosure: 1,
    sku: "PF-MURAL-BAROQUE",
    sku_aliases: '["ETSY-BAROQUE-01"]',
    created_at: 1000,
  },
  {
    id: "prod-wood-cars",
    slug: "wood-cars-marley",
    title: "Racing Crew Personalized Kids Room Wooden Name Sign",
    subtitle: "6mm Wood Sign",
    product_type: "WOOD_SIGN",
    preview_url: "/catalog/wood-cars-marley.jpg",
    master_path: "/tmp/cars.png",
    repeat_in: 0,
    aspect_ratio: 1.59,
    default_w_in: 18,
    default_h_in: 11.3,
    tags: "[]",
    ai_disclosure: 1,
    sku: "PF-WOOD-CARS",
    sku_aliases: "[]",
    created_at: 1000,
  },
];

const MOCK_VARIANTS: CatalogVariantRecord[] = [
  {
    id: "var-pf_wwd46x30",
    sku: "pf_wwd46x30",
    base_product_name: "Wood Wall Decor",
    category: "Wood Wall Decor",
    product_type: "WOOD_SIGN",
    material: "mdf_6mm",
    size_label: '46"x30"',
    width_in: 46,
    height_in: 30,
    is_sample: 0,
    price_bronze_usd: 91,
    price_silver_usd: 85,
    price_gold_usd: 81,
    price_platinum_usd: 78,
    unit_cost: 3100,
    cost_currency: "TRY",
    facility: "TURKEY_MDF",
    linked_product_id: "prod-wood-cars",
    mockup_label: '46" x 30"',
    created_at: 1000,
    updated_at: 1000,
  },
];

const MOCK_MAPPINGS: ChannelMappingRecord[] = [
  {
    id: "map-1",
    channel: "GOSHIPPO_ETSY",
    match_type: "LISTING_ID",
    match_key: "1748293012",
    product_id: "prod-wood-cars",
    variant_sku: "pf_wwd46x30",
    notes: "Etsy blank-SKU listing",
    created_at: 1000,
  },
  {
    id: "map-2",
    channel: "GOSHIPPO_ETSY",
    match_type: "TITLE_VARIATION",
    match_key: "custom racing wooden sign 46x30",
    product_id: "prod-wood-cars",
    variant_sku: "pf_wwd46x30",
    notes: "Saved title fallback",
    created_at: 1000,
  },
];

describe("6-Tier SKU & Etsy Listing Matching Engine", () => {
  it("matches exact variant SKU and LogicaPod lp_ equivalent prefix", () => {
    const pf = matchOrderLineItem(
      { orderedSku: "pf_wwd46x30", itemTitle: "Wood Wall Decor" },
      { products: MOCK_PRODUCTS, variants: MOCK_VARIANTS, mappings: MOCK_MAPPINGS }
    );
    assert.equal(pf.status, "EXACT");
    assert.equal(pf.productId, "prod-wood-cars");
    assert.equal(pf.variantSku, "pf_wwd46x30");
    assert.equal(pf.costCurrency, "TRY");
    assert.equal(pf.facility, "TURKEY_MDF");

    const lp = matchOrderLineItem(
      { orderedSku: "lp_wwd46x30", itemTitle: "Wood Wall Decor" },
      { products: MOCK_PRODUCTS, variants: MOCK_VARIANTS, mappings: MOCK_MAPPINGS }
    );
    assert.equal(lp.status, "EXACT");
    assert.equal(lp.variantSku, "pf_wwd46x30");
  });

  it("matches PREFIX variant SKUs and extracts dimensions + material hints", () => {
    const resWood = matchOrderLineItem(
      { orderedSku: "pf_wwd46x30-MARLEY", itemTitle: "Name Sign" },
      { products: MOCK_PRODUCTS, variants: MOCK_VARIANTS, mappings: MOCK_MAPPINGS }
    );
    assert.equal(resWood.status, "PREFIX");
    assert.equal(resWood.variantSku, "pf_wwd46x30");

    const resMural = matchOrderLineItem(
      { orderedSku: "PF-MURAL-BAROQUE-92X64-3M", itemTitle: "Wallpaper" },
      { products: MOCK_PRODUCTS, variants: MOCK_VARIANTS, mappings: MOCK_MAPPINGS }
    );
    assert.equal(resMural.status, "PREFIX");
    assert.equal(resMural.productId, "prod-mural-baroque");
    assert.equal(resMural.widthIn, 92);
    assert.equal(resMural.heightIn, 64);
    assert.equal(resMural.material, "3m_vinyl");
  });

  it("matches Etsy LISTING_ID when SKU is completely blank", () => {
    const res = matchOrderLineItem(
      {
        orderedSku: "",
        externalListingId: "1748293012",
        itemTitle: "Completely Different Etsy Title",
      },
      { products: MOCK_PRODUCTS, variants: MOCK_VARIANTS, mappings: MOCK_MAPPINGS }
    );
    assert.equal(res.status, "LISTING_MAP");
    assert.equal(res.productId, "prod-wood-cars");
    assert.equal(res.variantSku, "pf_wwd46x30");
  });

  it("matches saved normalized TITLE_VARIATION when SKU & Listing ID are blank", () => {
    const res = matchOrderLineItem(
      {
        orderedSku: "",
        itemTitle: "Custom Racing Wooden Sign",
        variationText: "46x30",
      },
      { products: MOCK_PRODUCTS, variants: MOCK_VARIANTS, mappings: MOCK_MAPPINGS }
    );
    assert.equal(res.status, "TITLE_MAP");
    assert.equal(res.productId, "prod-wood-cars");
  });

  it("flags first-time SKU-less overlapping title as SUGGESTED (locked)", () => {
    const res = matchOrderLineItem(
      {
        orderedSku: "",
        itemTitle: "Italian Baroque Trompe Wall Mural Peel Stick",
      },
      { products: MOCK_PRODUCTS, variants: MOCK_VARIANTS, mappings: MOCK_MAPPINGS }
    );
    assert.equal(res.status, "SUGGESTED");
    assert.equal(res.productId, "");
    assert.equal(res.suggestedProductId, "prod-mural-baroque");
  });

  it("returns UNMATCHED with empty productId for unknown orders (never products[0])", () => {
    const res = matchOrderLineItem(
      {
        orderedSku: "UNKNOWN-SKU-999",
        itemTitle: "Unrelated Custom Ceramic Mug",
      },
      { products: MOCK_PRODUCTS, variants: MOCK_VARIANTS, mappings: MOCK_MAPPINGS }
    );
    assert.equal(res.status, "UNMATCHED");
    assert.equal(res.productId, "");
  });

  it("supports explicit multi-currency TRY->USD item cost & split shipments in calculateOrderProfit", () => {
    // 3600 TRY / 36 rate = $100 explicit item cost + 2 split shipments ($17) + Stripe fee
    const pnl = calculateOrderProfit(
      {
        total_usd: 200,
        product_type: "WOOD_SIGN",
        prod_w_in: 46,
        prod_h_in: 30,
        quantity: 2,
        is_sample: 0,
      },
      DEFAULT_PRICING_CONFIG,
      { explicitItemsCostUsd: 3600 / 36, shipmentCount: 2 }
    );
    assert.equal(pnl.materialCostUsd, 100);
    assert.equal(pnl.shippingCostUsd, 17);
    assert.equal(pnl.stripeFeeUsd, 6.1);
    assert.equal(pnl.totalCostUsd, 123.1);
    assert.equal(pnl.netProfitUsd, 76.9);
  });

  it("keeps $0 stripe fee on multi-shipment reprints with explicit COGS", () => {
    const rp = calculateOrderProfit(
      {
        total_usd: 0,
        product_type: "WALL_MURAL",
        prod_w_in: 92,
        prod_h_in: 64,
        quantity: 2,
        is_sample: 0,
      },
      DEFAULT_PRICING_CONFIG,
      { explicitItemsCostUsd: 45, shipmentCount: 2 }
    );
    assert.equal(rp.isReprint, true);
    assert.equal(rp.stripeFeeUsd, 0);
    assert.equal(rp.shippingCostUsd, 17);
    assert.equal(rp.materialCostUsd, 45);
    assert.equal(rp.netProfitUsd, -62);
  });
});
