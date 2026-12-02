import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_COGS_CONFIG,
  DEFAULT_PRICING_CONFIG,
  type CostCurrency,
  type FacilityCode,
  type MaterialCode,
  type MerchantTier,
  type PricingFormulaConfig,
  type ProductType,
} from "./pricing";
import { decryptSecret, encryptSecret } from "./security";

export type MerchantBillingStatus = "PAID" | "OVERDUE" | "SUSPENDED" | "CLOSED";
export type MerchantAccountStatus = "ACTIVE" | "GRACE_PERIOD" | "SUSPENDED" | "CLOSED";

export interface MerchantAccountRecord {
  id: string;
  shop_name: string;
  owner_name: string;
  owner_email: string;
  tier: MerchantTier;
  monthly_fee_usd: number;
  billing_status: MerchantBillingStatus;
  account_status: MerchantAccountStatus;
  next_due_at: number;
  overdue_since: number | null;
  grace_days: number;
  auto_suspend_enabled: number;
  ai_credits_balance: number;
  ai_credits_used: number;
  last_reminder_day: number;
  notes: string;
  suspended_at: number | null;
  closed_at: number | null;
  created_at: number;
}

export interface MerchantPaymentRecord {
  id: string;
  merchant_id: string;
  payment_date: string;
  amount_usd: number;
  payment_type: "SUBSCRIPTION" | "ORDER_FULFILLMENT" | "AI_CREDITS" | "ADJUSTMENT";
  payment_method: string;
  status: "PAID" | "FAILED" | "REFUNDED";
  reference: string;
  created_at: number;
}

export interface AiToolPricingRecord {
  id: string;
  tool_key: string;
  name: string;
  description: string;
  credits_per_run: number;
  usd_per_credit: number;
  enabled: number;
  updated_at: number;
}

export interface AiCreditLedgerRecord {
  id: string;
  merchant_id: string;
  tool_key: string;
  credits_delta: number;
  amount_usd: number;
  note: string;
  created_at: number;
}

export interface EmailTemplateRecord {
  id: string;
  template_key: string;
  subject: string;
  body: string;
  enabled: number;
  updated_at: number;
}

export interface EmailLogRecord {
  id: string;
  merchant_id: string | null;
  recipient_email: string;
  template_key: string;
  subject: string;
  body: string;
  delivery_mode: "LOCAL_OUTBOX" | "RESEND" | "WEBHOOK";
  status: "LOGGED" | "SENT" | "FAILED";
  error_text: string | null;
  created_at: number;
}

export interface EmailPlatformSettings {
  provider: "LOCAL_OUTBOX" | "RESEND" | "WEBHOOK";
  from_email: string;
  from_name: string;
  resend_api_key: string;
  webhook_url: string;
  auto_suspend_grace_days: number;
  low_credit_threshold: number;
  auto_email_enabled: boolean;
}

export interface MaskedEmailPlatformSettings
  extends Omit<EmailPlatformSettings, "resend_api_key"> {
  resend_api_key: string;
  resendConfigured: boolean;
}

export type SkuMatchStatus =
  | "EXACT"
  | "ALIAS"
  | "PREFIX"
  | "LISTING_MAP"
  | "TITLE_MAP"
  | "SUGGESTED"
  | "MANUAL"
  | "UNMATCHED";

export interface ProductRecord {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  product_type: ProductType;
  preview_url: string;
  master_path: string;
  repeat_in: number;
  aspect_ratio: number;
  default_w_in: number;
  default_h_in: number;
  tags: string;
  ai_disclosure: number;
  sku?: string;
  sku_aliases?: string;
  created_at: number;
}

export interface CatalogVariantRecord {
  id: string;
  sku: string;
  base_product_name: string;
  category: string;
  product_type: ProductType;
  material: MaterialCode;
  size_label: string;
  width_in: number;
  height_in: number;
  is_sample: number;
  price_bronze_usd: number;
  price_silver_usd: number;
  price_gold_usd: number;
  price_platinum_usd: number;
  unit_cost: number;
  cost_currency: CostCurrency;
  facility: FacilityCode;
  linked_product_id: string | null;
  mockup_label: string;
  created_at: number;
  updated_at: number;
}

export interface ChannelMappingRecord {
  id: string;
  channel: string;
  match_type: "SKU" | "LISTING_ID" | "TITLE_VARIATION";
  match_key: string;
  product_id: string;
  variant_sku: string | null;
  notes: string;
  created_at: number;
}

export interface OrderItemRecord {
  id: string;
  order_id: string;
  item_index: number;
  ordered_sku: string;
  external_listing_id: string;
  variant_sku: string | null;
  product_id: string;
  sku_match_status: SkuMatchStatus;
  product_type: ProductType;
  item_title: string;
  variation_text: string;
  material: MaterialCode;
  is_sample: number;
  customer_w_in: number;
  customer_h_in: number;
  prod_w_in: number;
  prod_h_in: number;
  rolls_count: number;
  quantity: number;
  personalization_text: string;
  unit_price_usd: number;
  unit_cost: number;
  cost_currency: CostCurrency;
  facility: FacilityCode;
  print_file: string | null;
  raster_file: string | null;
  preview_file: string | null;
  qc_summary_json: string | null;
  stage: string;
  created_at: number;
}

export interface OrderShipmentRecord {
  id: string;
  order_id: string;
  facility: FacilityCode;
  item_ids_json: string;
  carrier: string | null;
  tracking_number: string | null;
  label_file: string | null;
  goshippo_transaction_id: string | null;
  status: string;
  created_at: number;
}

export interface OrderRecord {
  id: string;
  order_number: string;
  source_channel: "STOREFRONT_STRIPE" | "GOSHIPPO_ETSY" | "SHIPSTATION" | "MANUAL";
  shop_name: string;
  buyer_name: string;
  buyer_email: string;
  shipping_name: string;
  shipping_street1: string;
  shipping_city: string;
  shipping_state: string;
  shipping_zip: string;
  shipping_country: string;
  product_id: string;
  product_type: ProductType;
  item_title: string;
  material: MaterialCode;
  is_sample: number;
  customer_w_in: number;
  customer_h_in: number;
  prod_w_in: number;
  prod_h_in: number;
  rolls_count: number;
  quantity: number;
  crop_x: number;
  crop_y: number;
  personalization_text: string;
  saturation_boost: number;
  total_usd: number;
  payment_status: "PAID" | "PENDING";
  payment_method: string;
  stripe_session_id: string | null;
  stage:
    | "NEW"
    | "FILES_GENERATED"
    | "UPLOADED_KAYRAPRINTS"
    | "LABEL_CREATED"
    | "SHIPPED";
  print_file: string | null;
  raster_file: string | null;
  preview_file: string | null;
  receipt_file: string | null;
  label_file: string | null;
  tracking_number: string | null;
  carrier: string | null;
  goshippo_transaction_id: string | null;
  qc_summary_json: string | null;
  operator_notes: string;
  tracking_pushed_at: number | null;
  tracking_push_status: string;
  wood_revision: string;
  wood_proof_status: "NOT_REQUIRED" | "DRAFT" | "APPROVED";
  ordered_sku?: string;
  external_listing_id?: string;
  sku_match_status?: SkuMatchStatus;
  matched_variant_sku?: string | null;
  item_count?: number;
  items?: OrderItemRecord[];
  shipments?: OrderShipmentRecord[];
  ship_by_date: string;
  order_date: string;
  created_at: number;
}

export interface JobRecord {
  id: string;
  kind: string;
  order_id: string | null;
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED";
  progress: number;
  message: string;
  payload_json: string;
  result_json: string | null;
  error_text: string | null;
  attempts: number;
  created_at: number;
  updated_at: number;
}

export interface IntegrationSettings {
  shop_name: string;
  sender_name: string;
  sender_company: string;
  sender_phone: string;
  sender_street1: string;
  sender_city: string;
  sender_state: string;
  sender_zip: string;
  sender_country: string;
  goshippo_api_token: string;
  shipstation_api_key: string;
  shipstation_api_secret: string;
  stripe_secret_key: string;
  stripe_publishable_key: string;
  stripe_webhook_secret: string;
}

const g = globalThis as unknown as {
  __kayraDb?: DatabaseSync;
  __kayraSchema?: number;
};

const SCHEMA_VERSION = 7;

const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL,
  product_type TEXT NOT NULL,
  preview_url TEXT NOT NULL,
  master_path TEXT NOT NULL,
  repeat_in REAL NOT NULL DEFAULT 24.0,
  aspect_ratio REAL NOT NULL DEFAULT 1.5,
  default_w_in REAL NOT NULL DEFAULT 92.0,
  default_h_in REAL NOT NULL DEFAULT 64.0,
  tags TEXT NOT NULL DEFAULT '[]',
  ai_disclosure INTEGER NOT NULL DEFAULT 1,
  sku TEXT NOT NULL DEFAULT '',
  sku_aliases TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS catalog_variants (
  id TEXT PRIMARY KEY,
  sku TEXT UNIQUE NOT NULL,
  base_product_name TEXT NOT NULL,
  category TEXT NOT NULL,
  product_type TEXT NOT NULL,
  material TEXT NOT NULL,
  size_label TEXT NOT NULL,
  width_in REAL NOT NULL,
  height_in REAL NOT NULL,
  is_sample INTEGER NOT NULL DEFAULT 0,
  price_bronze_usd REAL NOT NULL DEFAULT 0,
  price_silver_usd REAL NOT NULL DEFAULT 0,
  price_gold_usd REAL NOT NULL DEFAULT 0,
  price_platinum_usd REAL NOT NULL DEFAULT 0,
  unit_cost REAL NOT NULL DEFAULT 0,
  cost_currency TEXT NOT NULL DEFAULT 'USD',
  facility TEXT NOT NULL DEFAULT 'HOUSTON_US',
  linked_product_id TEXT,
  mockup_label TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS channel_mappings (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL,
  match_type TEXT NOT NULL,
  match_key TEXT NOT NULL,
  product_id TEXT NOT NULL,
  variant_sku TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  UNIQUE(match_type, match_key)
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL,
  source_channel TEXT NOT NULL,
  shop_name TEXT NOT NULL,
  buyer_name TEXT NOT NULL,
  buyer_email TEXT NOT NULL,
  shipping_name TEXT NOT NULL,
  shipping_street1 TEXT NOT NULL,
  shipping_city TEXT NOT NULL,
  shipping_state TEXT NOT NULL,
  shipping_zip TEXT NOT NULL,
  shipping_country TEXT NOT NULL DEFAULT 'US',
  product_id TEXT NOT NULL,
  product_type TEXT NOT NULL,
  item_title TEXT NOT NULL,
  material TEXT NOT NULL,
  is_sample INTEGER NOT NULL DEFAULT 0,
  customer_w_in REAL NOT NULL,
  customer_h_in REAL NOT NULL,
  prod_w_in REAL NOT NULL,
  prod_h_in REAL NOT NULL,
  rolls_count INTEGER NOT NULL DEFAULT 1,
  quantity INTEGER NOT NULL DEFAULT 1,
  crop_x REAL NOT NULL DEFAULT 0.5,
  crop_y REAL NOT NULL DEFAULT 0.5,
  personalization_text TEXT NOT NULL DEFAULT '',
  saturation_boost INTEGER NOT NULL DEFAULT 15,
  total_usd REAL NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'PAID',
  payment_method TEXT NOT NULL DEFAULT 'Paid via Stripe',
  stripe_session_id TEXT,
  stage TEXT NOT NULL DEFAULT 'NEW',
  print_file TEXT,
  raster_file TEXT,
  preview_file TEXT,
  receipt_file TEXT,
  label_file TEXT,
  tracking_number TEXT,
  carrier TEXT,
  goshippo_transaction_id TEXT,
  qc_summary_json TEXT,
  operator_notes TEXT NOT NULL DEFAULT '',
  tracking_pushed_at INTEGER,
  tracking_push_status TEXT NOT NULL DEFAULT '',
  wood_revision TEXT NOT NULL DEFAULT 'Rev01',
  wood_proof_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
  ordered_sku TEXT NOT NULL DEFAULT '',
  external_listing_id TEXT NOT NULL DEFAULT '',
  sku_match_status TEXT NOT NULL DEFAULT 'EXACT',
  matched_variant_sku TEXT,
  item_count INTEGER NOT NULL DEFAULT 1,
  ship_by_date TEXT NOT NULL,
  order_date TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  item_index INTEGER NOT NULL DEFAULT 1,
  ordered_sku TEXT NOT NULL DEFAULT '',
  external_listing_id TEXT NOT NULL DEFAULT '',
  variant_sku TEXT,
  product_id TEXT NOT NULL,
  sku_match_status TEXT NOT NULL DEFAULT 'EXACT',
  product_type TEXT NOT NULL,
  item_title TEXT NOT NULL,
  variation_text TEXT NOT NULL DEFAULT '',
  material TEXT NOT NULL,
  is_sample INTEGER NOT NULL DEFAULT 0,
  customer_w_in REAL NOT NULL,
  customer_h_in REAL NOT NULL,
  prod_w_in REAL NOT NULL,
  prod_h_in REAL NOT NULL,
  rolls_count INTEGER NOT NULL DEFAULT 1,
  quantity INTEGER NOT NULL DEFAULT 1,
  personalization_text TEXT NOT NULL DEFAULT '',
  unit_price_usd REAL NOT NULL DEFAULT 0,
  unit_cost REAL NOT NULL DEFAULT 0,
  cost_currency TEXT NOT NULL DEFAULT 'USD',
  facility TEXT NOT NULL DEFAULT 'HOUSTON_US',
  print_file TEXT,
  raster_file TEXT,
  preview_file TEXT,
  qc_summary_json TEXT,
  stage TEXT NOT NULL DEFAULT 'NEW',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS order_shipments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  facility TEXT NOT NULL DEFAULT 'HOUSTON_US',
  item_ids_json TEXT NOT NULL DEFAULT '[]',
  carrier TEXT,
  tracking_number TEXT,
  label_file TEXT,
  goshippo_transaction_id TEXT,
  status TEXT NOT NULL DEFAULT 'LABEL_CREATED',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  order_id TEXT,
  status TEXT NOT NULL DEFAULT 'QUEUED',
  progress INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL DEFAULT '{}',
  result_json TEXT,
  error_text TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS merchant_accounts (
  id TEXT PRIMARY KEY,
  shop_name TEXT UNIQUE NOT NULL,
  owner_name TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  tier TEXT NOT NULL DEFAULT 'BRONZE',
  monthly_fee_usd REAL NOT NULL DEFAULT 29.0,
  billing_status TEXT NOT NULL DEFAULT 'PAID',
  account_status TEXT NOT NULL DEFAULT 'ACTIVE',
  next_due_at INTEGER NOT NULL,
  overdue_since INTEGER,
  grace_days INTEGER NOT NULL DEFAULT 5,
  auto_suspend_enabled INTEGER NOT NULL DEFAULT 1,
  ai_credits_balance INTEGER NOT NULL DEFAULT 100,
  ai_credits_used INTEGER NOT NULL DEFAULT 0,
  last_reminder_day INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  suspended_at INTEGER,
  closed_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS merchant_payments (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL,
  payment_date TEXT NOT NULL,
  amount_usd REAL NOT NULL,
  payment_type TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PAID',
  reference TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_tool_pricing (
  id TEXT PRIMARY KEY,
  tool_key TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  credits_per_run INTEGER NOT NULL DEFAULT 5,
  usd_per_credit REAL NOT NULL DEFAULT 0.10,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_credit_ledger (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL,
  tool_key TEXT NOT NULL,
  credits_delta INTEGER NOT NULL,
  amount_usd REAL NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS email_templates (
  id TEXT PRIMARY KEY,
  template_key TEXT UNIQUE NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS email_logs (
  id TEXT PRIMARY KEY,
  merchant_id TEXT,
  recipient_email TEXT NOT NULL,
  template_key TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  delivery_mode TEXT NOT NULL,
  status TEXT NOT NULL,
  error_text TEXT,
  created_at INTEGER NOT NULL
);
`;

export function deriveDefaultProductSku(slug: string): string {
  const clean = (slug || "PRODUCT")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `PF-${clean || "ITEM"}`;
}

function seedDefaultCatalogVariantsIfEmpty(d: DatabaseSync) {
  const countRow = d
    .prepare("SELECT COUNT(*) as c FROM catalog_variants")
    .get() as { c: number };
  if (countRow.c > 0) return;

  const nowTs = Math.floor(Date.now() / 1000);
  const stmt = d.prepare(`
    INSERT OR IGNORE INTO catalog_variants (
      id, sku, base_product_name, category, product_type, material, size_label,
      width_in, height_in, is_sample,
      price_bronze_usd, price_silver_usd, price_gold_usd, price_platinum_usd,
      unit_cost, cost_currency, facility, linked_product_id, mockup_label,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const defaults: Array<{
    sku: string;
    base: string;
    cat: string;
    pt: ProductType;
    mat: MaterialCode;
    size: string;
    w: number;
    h: number;
    sample: number;
    b: number;
    s: number;
    g: number;
    p: number;
    cost: number;
    curr: CostCurrency;
    fac: FacilityCode;
    linked: string | null;
    mockup: string;
  }> = [
    // Wallpaper Samples (USD)
    { sku: "pf_nonwoven_sample", base: "Wallpaper / Wall Mural", cat: "Wallpaper", pt: "WALL_MURAL", mat: "traditional_nonwoven", size: "Sample (20\"x15\")", w: 20, h: 15, sample: 1, b: 6.5, s: 6.0, g: 6.0, p: 6.0, cost: 3.5, curr: "USD", fac: "HOUSTON_US", linked: "prod-mural-baroque", mockup: "Sample Swatch" },
    { sku: "pf_peelstick_sample", base: "Wallpaper / Wall Mural", cat: "Wallpaper", pt: "WALL_MURAL", mat: "textured_peel_stick", size: "Sample (20\"x15\")", w: 20, h: 15, sample: 1, b: 6.5, s: 6.0, g: 6.0, p: 6.0, cost: 3.5, curr: "USD", fac: "HOUSTON_US", linked: "prod-seamless-branch", mockup: "Sample Swatch" },
    { sku: "pf_3m_sample", base: "Wallpaper / Wall Mural", cat: "Wallpaper", pt: "SEAMLESS_ROLL", mat: "3m_vinyl", size: "Sample (20\"x15\")", w: 20, h: 15, sample: 1, b: 6.5, s: 6.0, g: 6.0, p: 6.0, cost: 3.5, curr: "USD", fac: "HOUSTON_US", linked: "prod-seamless-cream", mockup: "Sample Swatch" },
    // Wallpaper Full Panels (USD)
    { sku: "pf_nonwoven_92x64", base: "Wallpaper / Wall Mural", cat: "Wallpaper", pt: "WALL_MURAL", mat: "traditional_nonwoven", size: "92\"x64\" (4 Panels)", w: 92, h: 64, sample: 0, b: 195, s: 182, g: 170, p: 160, cost: 59.0, curr: "USD", fac: "HOUSTON_US", linked: "prod-mural-baroque", mockup: "4-Panel Mural" },
    { sku: "pf_peelstick_92x64", base: "Wallpaper / Wall Mural", cat: "Wallpaper", pt: "WALL_MURAL", mat: "textured_peel_stick", size: "92\"x64\" (4 Panels)", w: 92, h: 64, sample: 0, b: 228, s: 214, g: 199, p: 188, cost: 68.0, curr: "USD", fac: "HOUSTON_US", linked: "prod-mural-baroque", mockup: "4-Panel Peel & Stick" },
    { sku: "pf_3m_92x64", base: "Wallpaper / Wall Mural", cat: "Wallpaper", pt: "SEAMLESS_ROLL", mat: "3m_vinyl", size: "92\"x64\" (4 Panels)", w: 92, h: 64, sample: 0, b: 218, s: 205, g: 192, p: 180, cost: 64.0, curr: "USD", fac: "HOUSTON_US", linked: "prod-seamless-branch", mockup: "3M Vinyl 4-Panel" },
    { sku: "pf_nonwoven_138x94", base: "Wallpaper / Wall Mural", cat: "Wallpaper", pt: "WALL_MURAL", mat: "traditional_nonwoven", size: "138\"x94\" (6 Panels)", w: 138, h: 94, sample: 0, b: 410, s: 385, g: 360, p: 338, cost: 130.0, curr: "USD", fac: "HOUSTON_US", linked: "prod-mural-heron", mockup: "6-Panel Panoramic" },
    // Wood Wall Decor (6mm MDF, Turkey Facility, TRY unit costs + USD tier prices)
    { sku: "pf_wwd46x30", base: "Wood Wall Decor", cat: "Wood Wall Decor", pt: "WOOD_SIGN", mat: "mdf_6mm", size: "46\"x30\"", w: 46, h: 30, sample: 0, b: 91, s: 85, g: 81, p: 78, cost: 3100, curr: "TRY", fac: "TURKEY_MDF", linked: "prod-wood-cars", mockup: "46\" x 30\"" },
    { sku: "pf_wwd46x23", base: "Wood Wall Decor", cat: "Wood Wall Decor", pt: "WOOD_SIGN", mat: "mdf_6mm", size: "46\"x23\"", w: 46, h: 23, sample: 0, b: 82, s: 75, g: 72, p: 69, cost: 2730, curr: "TRY", fac: "TURKEY_MDF", linked: "prod-wood-cars", mockup: "46\" x 23\"" },
    { sku: "pf_wwd44x30", base: "Wood Wall Decor", cat: "Wood Wall Decor", pt: "WOOD_SIGN", mat: "mdf_6mm", size: "44\"x30\"", w: 44, h: 30, sample: 0, b: 84, s: 77.5, g: 75, p: 71, cost: 2820, curr: "TRY", fac: "TURKEY_MDF", linked: "prod-wood-cars", mockup: "44\" x 30\"" },
    { sku: "pf_wwd44x22", base: "Wood Wall Decor", cat: "Wood Wall Decor", pt: "WOOD_SIGN", mat: "mdf_6mm", size: "44\"x22\"", w: 44, h: 22, sample: 0, b: 73, s: 68, g: 65, p: 62, cost: 2450, curr: "TRY", fac: "TURKEY_MDF", linked: "prod-wood-cars", mockup: "44\" x 22\"" },
    { sku: "pf_wwd42x30", base: "Wood Wall Decor", cat: "Wood Wall Decor", pt: "WOOD_SIGN", mat: "mdf_6mm", size: "42\"x30\"", w: 42, h: 30, sample: 0, b: 95, s: 88, g: 84, p: 81, cost: 2730, curr: "TRY", fac: "TURKEY_MDF", linked: "prod-wood-cars", mockup: "42\" x 30\"" },
    { sku: "pf_wwd42x21", base: "Wood Wall Decor", cat: "Wood Wall Decor", pt: "WOOD_SIGN", mat: "mdf_6mm", size: "42\"x21\"", w: 42, h: 21, sample: 0, b: 68, s: 63, g: 60, p: 57, cost: 2256, curr: "TRY", fac: "TURKEY_MDF", linked: "prod-wood-cars", mockup: "42\" x 21\"" },
    { sku: "pf_wwd40x30", base: "Wood Wall Decor", cat: "Wood Wall Decor", pt: "WOOD_SIGN", mat: "mdf_6mm", size: "40\"x30\"", w: 40, h: 30, sample: 0, b: 77, s: 72, g: 69, p: 65, cost: 2600, curr: "TRY", fac: "TURKEY_MDF", linked: "prod-wood-cars", mockup: "40\" x 30\"" },
    { sku: "pf_wwd40x20", base: "Wood Wall Decor", cat: "Wood Wall Decor", pt: "WOOD_SIGN", mat: "mdf_6mm", size: "40\"x20\"", w: 40, h: 20, sample: 0, b: 62, s: 57, g: 55, p: 52, cost: 2070, curr: "TRY", fac: "TURKEY_MDF", linked: "prod-wood-cars", mockup: "40\" x 20\"" },
    { sku: "pf_wwd38x30", base: "Wood Wall Decor", cat: "Wood Wall Decor", pt: "WOOD_SIGN", mat: "mdf_6mm", size: "38\"x30\"", w: 38, h: 30, sample: 0, b: 71, s: 66, g: 64, p: 61, cost: 2400, curr: "TRY", fac: "TURKEY_MDF", linked: "prod-wood-cars", mockup: "38\" x 30\"" },
    { sku: "pf_wwd38x19", base: "Wood Wall Decor", cat: "Wood Wall Decor", pt: "WOOD_SIGN", mat: "mdf_6mm", size: "38\"x19\"", w: 38, h: 19, sample: 0, b: 57, s: 52, g: 50, p: 48, cost: 1900, curr: "TRY", fac: "TURKEY_MDF", linked: "prod-wood-cars", mockup: "38\" x 19\"" },
    { sku: "pf_wwd36x30", base: "Wood Wall Decor", cat: "Wood Wall Decor", pt: "WOOD_SIGN", mat: "mdf_6mm", size: "36\"x30\"", w: 36, h: 30, sample: 0, b: 65, s: 60, g: 58, p: 55, cost: 2160, curr: "TRY", fac: "TURKEY_MDF", linked: "prod-wood-cars", mockup: "36\" x 30\"" },
    { sku: "pf_wwd36x18", base: "Wood Wall Decor", cat: "Wood Wall Decor", pt: "WOOD_SIGN", mat: "mdf_6mm", size: "36\"x18\"", w: 36, h: 18, sample: 0, b: 51, s: 47, g: 45, p: 43, cost: 1690, curr: "TRY", fac: "TURKEY_MDF", linked: "prod-wood-cars", mockup: "36\" x 18\"" },
    { sku: "pf_wwd24x15", base: "Wood Wall Decor", cat: "Wood Wall Decor", pt: "WOOD_SIGN", mat: "mdf_6mm", size: "24\"x15\"", w: 24, h: 15, sample: 0, b: 42, s: 38, g: 36, p: 34, cost: 1250, curr: "TRY", fac: "TURKEY_MDF", linked: "prod-wood-cars", mockup: "24\" x 15\"" },
    { sku: "pf_wwd18x11", base: "Wood Wall Decor", cat: "Wood Wall Decor", pt: "WOOD_SIGN", mat: "mdf_6mm", size: "18\"x11.3\"", w: 18, h: 11.3, sample: 0, b: 34, s: 31, g: 29, p: 27, cost: 950, curr: "TRY", fac: "TURKEY_MDF", linked: "prod-wood-cars", mockup: "18\" x 11.3\"" },
    // Stickers & Posters (USD, Houston)
    { sku: "pf_stk_3x3", base: "Die-Cut Vinyl Sticker", cat: "Sticker", pt: "STICKER", mat: "vinyl_sticker", size: "3\"x3\" CutContour", w: 3, h: 3, sample: 0, b: 12, s: 10.5, g: 9.5, p: 8.5, cost: 2.1, curr: "USD", fac: "HOUSTON_US", linked: null, mockup: "3\" x 3\" Die-Cut" },
    { sku: "pf_stk_6x6", base: "Die-Cut Vinyl Sticker", cat: "Sticker", pt: "STICKER", mat: "vinyl_sticker", size: "6\"x6\" CutContour", w: 6, h: 6, sample: 0, b: 16, s: 14, g: 12.5, p: 11, cost: 2.8, curr: "USD", fac: "HOUSTON_US", linked: null, mockup: "6\" x 6\" Die-Cut" },
    { sku: "pf_pst_18x24", base: "Fine Art Poster", cat: "Poster", pt: "POSTER", mat: "archival_poster", size: "18\"x24\"", w: 18, h: 24, sample: 0, b: 22, s: 19, g: 17, p: 15, cost: 4.9, curr: "USD", fac: "HOUSTON_US", linked: null, mockup: "18\" x 24\" 200gsm" },
    { sku: "pf_pst_24x36", base: "Fine Art Poster", cat: "Poster", pt: "POSTER", mat: "archival_poster", size: "24\"x36\"", w: 24, h: 36, sample: 0, b: 32, s: 28, g: 25, p: 22, cost: 8.1, curr: "USD", fac: "HOUSTON_US", linked: null, mockup: "24\" x 36\" 200gsm" },
  ];

  for (const v of defaults) {
    stmt.run(
      `var-${v.sku}`,
      v.sku,
      v.base,
      v.cat,
      v.pt,
      v.mat,
      v.size,
      v.w,
      v.h,
      v.sample,
      v.b,
      v.s,
      v.g,
      v.p,
      v.cost,
      v.curr,
      v.fac,
      v.linked,
      v.mockup,
      nowTs,
      nowTs
    );
  }
}

function migrateDatabase(d: DatabaseSync) {
  const prodCols = d.prepare("PRAGMA table_info(products)").all() as unknown as {
    name: string;
  }[];
  const prodColSet = new Set(prodCols.map((c) => c.name));
  if (!prodColSet.has("sku")) {
    d.exec("ALTER TABLE products ADD COLUMN sku TEXT NOT NULL DEFAULT ''");
  }
  if (!prodColSet.has("sku_aliases")) {
    d.exec("ALTER TABLE products ADD COLUMN sku_aliases TEXT NOT NULL DEFAULT '[]'");
  }

  const allProds = d
    .prepare("SELECT id, slug, sku FROM products")
    .all() as unknown as { id: string; slug: string; sku: string }[];
  const updateProdSku = d.prepare("UPDATE products SET sku = ? WHERE id = ?");
  for (const p of allProds) {
    if (!p.sku?.trim()) {
      updateProdSku.run(deriveDefaultProductSku(p.slug), p.id);
    }
  }

  const cols = d.prepare("PRAGMA table_info(orders)").all() as unknown as {
    name: string;
  }[];
  const colSet = new Set(cols.map((c) => c.name));
  if (!colSet.has("operator_notes")) {
    d.exec("ALTER TABLE orders ADD COLUMN operator_notes TEXT NOT NULL DEFAULT ''");
  }
  if (!colSet.has("tracking_pushed_at")) {
    d.exec("ALTER TABLE orders ADD COLUMN tracking_pushed_at INTEGER");
  }
  if (!colSet.has("tracking_push_status")) {
    d.exec("ALTER TABLE orders ADD COLUMN tracking_push_status TEXT NOT NULL DEFAULT ''");
  }
  if (!colSet.has("wood_revision")) {
    d.exec("ALTER TABLE orders ADD COLUMN wood_revision TEXT NOT NULL DEFAULT 'Rev01'");
  }
  if (!colSet.has("wood_proof_status")) {
    d.exec("ALTER TABLE orders ADD COLUMN wood_proof_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED'");
  }
  if (!colSet.has("ordered_sku")) {
    d.exec("ALTER TABLE orders ADD COLUMN ordered_sku TEXT NOT NULL DEFAULT ''");
  }
  if (!colSet.has("external_listing_id")) {
    d.exec("ALTER TABLE orders ADD COLUMN external_listing_id TEXT NOT NULL DEFAULT ''");
  }
  if (!colSet.has("sku_match_status")) {
    d.exec("ALTER TABLE orders ADD COLUMN sku_match_status TEXT NOT NULL DEFAULT 'EXACT'");
  }
  if (!colSet.has("matched_variant_sku")) {
    d.exec("ALTER TABLE orders ADD COLUMN matched_variant_sku TEXT");
  }
  if (!colSet.has("item_count")) {
    d.exec("ALTER TABLE orders ADD COLUMN item_count INTEGER NOT NULL DEFAULT 1");
  }

  seedDefaultCatalogVariantsIfEmpty(d);

  // Backfill order_items row for legacy single-item orders missing rows in order_items
  const ordersWithoutItems = d
    .prepare(
      `SELECT o.* FROM orders o
       LEFT JOIN order_items oi ON oi.order_id = o.id
       WHERE oi.id IS NULL`
    )
    .all() as unknown as OrderRecord[];

  if (ordersWithoutItems.length > 0) {
    const insItem = d.prepare(`
      INSERT INTO order_items (
        id, order_id, item_index, ordered_sku, external_listing_id, variant_sku,
        product_id, sku_match_status, product_type, item_title, variation_text,
        material, is_sample, customer_w_in, customer_h_in, prod_w_in, prod_h_in,
        rolls_count, quantity, personalization_text, unit_price_usd, unit_cost,
        cost_currency, facility, print_file, raster_file, preview_file, qc_summary_json,
        stage, created_at
      ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const o of ordersWithoutItems) {
      const facility: FacilityCode =
        o.product_type === "WOOD_SIGN" ? "TURKEY_MDF" : "HOUSTON_US";
      const currency: CostCurrency =
        o.product_type === "WOOD_SIGN" ? "TRY" : "USD";
      insItem.run(
        `${o.id}-item-1`,
        o.id,
        o.ordered_sku || "",
        o.external_listing_id || "",
        o.matched_variant_sku || null,
        o.product_id,
        o.sku_match_status || "EXACT",
        o.product_type,
        o.item_title,
        o.material,
        o.is_sample,
        o.customer_w_in,
        o.customer_h_in,
        o.prod_w_in,
        o.prod_h_in,
        o.rolls_count,
        o.quantity,
        o.personalization_text || "",
        Number((o.total_usd / Math.max(1, o.quantity)).toFixed(2)),
        currency,
        facility,
        o.print_file,
        o.raster_file,
        o.preview_file,
        o.qc_summary_json,
        o.stage,
        o.created_at
      );
    }
  }

  seedDefaultPlatformAdminDataIfEmpty(d);
}

function seedDefaultPlatformAdminDataIfEmpty(d: DatabaseSync) {
  const nowTs = Math.floor(Date.now() / 1000);
  const DAY = 86400;

  const merchCount = (
    d.prepare("SELECT COUNT(*) as c FROM merchant_accounts").get() as { c: number }
  ).c;
  if (merchCount === 0) {
    const insMerch = d.prepare(`
      INSERT INTO merchant_accounts (
        id, shop_name, owner_name, owner_email, tier, monthly_fee_usd,
        billing_status, account_status, next_due_at, overdue_since, grace_days,
        auto_suspend_enabled, ai_credits_balance, ai_credits_used,
        last_reminder_day, notes, suspended_at, closed_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)
    `);

    insMerch.run(
      "merch-alpwallstudio",
      "AlpWallStudio",
      "Alp Kaya",
      "alp@alpwallstudio.com",
      "GOLD",
      79.0,
      "PAID",
      "ACTIVE",
      nowTs + 22 * DAY,
      null,
      5,
      1,
      320,
      180,
      0,
      "Primary high-volume wallpaper & wood decor merchant.",
      nowTs - 60 * DAY
    );
    insMerch.run(
      "merch-nordictimber",
      "NordicTimberSigns",
      "Freya Lindholm",
      "billing@nordictimbersigns.com",
      "SILVER",
      49.0,
      "OVERDUE",
      "GRACE_PERIOD",
      nowTs - 3 * DAY,
      nowTs - 3 * DAY,
      5,
      1,
      45,
      155,
      1,
      "Overdue 3 days (Day 1 notice sent; Day 3 notice queued).",
      nowTs - 45 * DAY
    );
    insMerch.run(
      "merch-coastalwall",
      "CoastalWallCo",
      "Devon Brooks",
      "devon@coastalwallco.com",
      "BRONZE",
      29.0,
      "OVERDUE",
      "GRACE_PERIOD",
      nowTs - 6 * DAY,
      nowTs - 6 * DAY,
      5,
      1,
      12,
      88,
      3,
      "Overdue 6 days — exceeds 5-day grace window; auto-suspend ready.",
      nowTs - 35 * DAY
    );
  }

  const payCount = (
    d.prepare("SELECT COUNT(*) as c FROM merchant_payments").get() as { c: number }
  ).c;
  if (payCount === 0) {
    const insPay = d.prepare(`
      INSERT INTO merchant_payments (
        id, merchant_id, payment_date, amount_usd, payment_type,
        payment_method, status, reference, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const fmtDate = (daysAgo: number) =>
      new Date((nowTs - daysAgo * DAY) * 1000).toISOString().slice(0, 10);

    insPay.run("pay-alp-1", "merch-alpwallstudio", fmtDate(38), 79.0, "SUBSCRIPTION", "Stripe Visa •••• 4242", "PAID", "INV-2026-1001", nowTs - 38 * DAY);
    insPay.run("pay-alp-2", "merch-alpwallstudio", fmtDate(19), 50.0, "AI_CREDITS", "Stripe Visa •••• 4242", "PAID", "CRD-2026-1042", nowTs - 19 * DAY);
    insPay.run("pay-alp-3", "merch-alpwallstudio", fmtDate(8), 79.0, "SUBSCRIPTION", "Stripe Visa •••• 4242", "PAID", "INV-2026-1108", nowTs - 8 * DAY);
    insPay.run("pay-alp-4", "merch-alpwallstudio", fmtDate(2), 184.5, "ORDER_FULFILLMENT", "ACH Auto-Debit", "PAID", "BATCH-8841", nowTs - 2 * DAY);
    insPay.run("pay-nord-1", "merch-nordictimber", fmtDate(33), 49.0, "SUBSCRIPTION", "Stripe Mastercard •••• 8810", "PAID", "INV-2026-0988", nowTs - 33 * DAY);
    insPay.run("pay-coast-1", "merch-coastalwall", fmtDate(36), 29.0, "SUBSCRIPTION", "Stripe Visa •••• 1190", "PAID", "INV-2026-0912", nowTs - 36 * DAY);
  }

  const aiCount = (
    d.prepare("SELECT COUNT(*) as c FROM ai_tool_pricing").get() as { c: number }
  ).c;
  if (aiCount === 0) {
    const insAi = d.prepare(`
      INSERT INTO ai_tool_pricing (
        id, tool_key, name, description, credits_per_run, usd_per_credit, enabled, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insAi.run("ai-mockup", "ai_mockup_gen", "AI Room Mockup Generator", "Photorealistic interior wall placement preview for Etsy listings.", 5, 0.1, 1, nowTs);
    insAi.run("ai-upscale", "ai_upscale_4k", "AI 4K Mural Upscaler", "Upscales customer images cleanly to 150–300 PPI mural print resolution.", 8, 0.1, 1, nowTs);
    insAi.run("ai-bgremove", "ai_bg_remove", "AI Background Remover", "Creates crisp alpha silhouette masks for #00FF00 sticker/wood CutContour.", 3, 0.1, 1, nowTs);
    insAi.run("ai-woodart", "ai_wood_sign_art", "AI Custom Name Plaque Concept", "Generates laser-ready 6mm MDF layered wood decor layout variations.", 10, 0.1, 1, nowTs);
    insAi.run("ai-seo", "ai_etsy_seo", "AI Etsy Listing SEO Writer", "Writes optimized titles, 13 Etsy tags, and buyer dimension guides.", 2, 0.1, 1, nowTs);
  }

  const tplCount = (
    d.prepare("SELECT COUNT(*) as c FROM email_templates").get() as { c: number }
  ).c;
  if (tplCount === 0) {
    const insTpl = d.prepare(`
      INSERT INTO email_templates (id, template_key, subject, body, enabled, updated_at)
      VALUES (?, ?, ?, ?, 1, ?)
    `);
    insTpl.run(
      "tpl-day1",
      "BILLING_REMINDER_DAY1",
      "[PodFinch] Action Needed: Monthly Subscription Past Due ({{shop_name}})",
      "Hi {{owner_name}},\n\nYour monthly PodFinch platform fee (${{monthly_fee_usd}}) for {{shop_name}} is {{days_overdue}} day(s) past due.\n\nPlease settle your balance within {{grace_days}} days to keep storefront sync and production fulfillment active.\n\nThank you,\nPodFinch Billing Team",
      nowTs
    );
    insTpl.run(
      "tpl-day3",
      "BILLING_REMINDER_DAY3",
      "[PodFinch] Urgent Notice (Day 3): Account Suspension in 48 Hours — {{shop_name}}",
      "Hi {{owner_name}},\n\nThis is a reminder that {{shop_name}} is {{days_overdue}} days past due (${{monthly_fee_usd}} USD).\n\nAccounts unpaid after {{grace_days}} days are automatically suspended until payment is confirmed.\n\nPodFinch Platform Operations",
      nowTs
    );
    insTpl.run(
      "tpl-day5",
      "ACCOUNT_SUSPENDED_DAY5",
      "[PodFinch] Account Automatically Suspended ({{shop_name}})",
      "Hi {{owner_name}},\n\nBecause your monthly invoice (${{monthly_fee_usd}} USD) remained unpaid past the {{grace_days}}-day grace period ({{days_overdue}} days overdue), {{shop_name}} has been automatically suspended.\n\nSubmit payment or contact platform support to reactivate your store immediately.\n\nPodFinch Billing Team",
      nowTs
    );
    insTpl.run(
      "tpl-paid",
      "PAYMENT_CONFIRMED",
      "[PodFinch] Payment Confirmed for {{shop_name}} (${{amount_usd}} USD)",
      "Hi {{owner_name}},\n\nWe received your payment of ${{amount_usd}} USD (Ref: {{reference}}). Your account status is now ACTIVE and billing is current.\n\nThank you for building with PodFinch!",
      nowTs
    );
    insTpl.run(
      "tpl-lowcr",
      "LOW_AI_CREDITS",
      "[PodFinch] Low AI Credit Balance Alert — {{shop_name}}",
      "Hi {{owner_name}},\n\nYour store {{shop_name}} has {{ai_credits_balance}} AI credits remaining. Top up your credit wallet to prevent interruptions in AI Mockups, 4K Upscaling, and CutContour masking.\n\nPodFinch Platform Operations",
      nowTs
    );
    insTpl.run(
      "tpl-closed",
      "ACCOUNT_CLOSED",
      "[PodFinch] Account Status Update: {{shop_name}} Closed",
      "Hi {{owner_name}},\n\nAs requested/processed by platform administration, your merchant account {{shop_name}} has been closed. Contact support within 30 days if you need an archive export.\n\nPodFinch Platform Operations",
      nowTs
    );
  }
}

export function getDb(): DatabaseSync {
  if (g.__kayraDb && g.__kayraSchema === SCHEMA_VERSION) {
    return g.__kayraDb;
  }
  const dataDir = path.join(process.cwd(), "data");
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "kayrapod.db");
  const d = g.__kayraDb ?? new DatabaseSync(dbPath);
  d.exec(SCHEMA_SQL);
  migrateDatabase(d);
  seedDatabaseIfNeeded(d);
  g.__kayraDb = d;
  g.__kayraSchema = SCHEMA_VERSION;
  return d;
}

function seedDatabaseIfNeeded(d: DatabaseSync) {
  const countRow = d.prepare("SELECT COUNT(*) as c FROM products").get() as {
    c: number;
  };
  if (countRow.c === 0) {
    const nowTs = Math.floor(Date.now() / 1000);
    const cwd = process.cwd().replace(/\\/g, "/");

    const seedProducts: ProductRecord[] = [
      {
        id: "prod-mural-baroque",
        slug: "mural-italian-baroque",
        title: "Italian Baroque Trompe L'oeil Ceiling & Wall Mural",
        subtitle:
          "One Complete Wall Design · Numbered Panels · Custom 23\" Step Sizing",
        product_type: "WALL_MURAL",
        preview_url: "/catalog/mural-italian-baroque.jpg",
        master_path: `${cwd}/data/masters/wallpaper/mural-italian-baroque.tif`,
        repeat_in: 0,
        aspect_ratio: 1.333,
        default_w_in: 90,
        default_h_in: 64,
        tags: JSON.stringify([
          "baroque wall mural",
          "trompe loeil mural",
          "ceiling wallpaper",
          "italian fresco mural",
          "peel and stick mural",
          "classical cloud art",
          "renaissance mural",
          "3m vinyl wallpaper",
          "luxury fabric mural",
          "architectural wall",
          "statement wall art",
          "custom size mural",
          "dramatic room decor",
        ]),
        ai_disclosure: 1,
        created_at: nowTs,
      },
      {
        id: "prod-mural-heron",
        slug: "mural-sage-heron",
        title: "Sage Heron Garden Panoramic Botanical Wall Mural",
        subtitle:
          "Scenic Botanical Landscape · Supplied in 23\" Usable Coverage Panels",
        product_type: "WALL_MURAL",
        preview_url: "/catalog/mural-sage-heron.jpg",
        master_path: `${cwd}/data/masters/wallpaper/mural-sage-heron.tif`,
        repeat_in: 0,
        aspect_ratio: 1.333,
        default_w_in: 135,
        default_h_in: 94,
        tags: JSON.stringify([
          "sage green mural",
          "heron bird wallpaper",
          "botanical wall mural",
          "chinoiserie garden",
          "coastal bird mural",
          "peel and stick mural",
          "textured fabric wall",
          "living room mural",
          "bedroom feature wall",
          "nature landscape art",
          "waterbird wallpaper",
          "custom wall mural",
          "tranquil room decor",
        ]),
        ai_disclosure: 1,
        created_at: nowTs,
      },
      {
        id: "prod-mural-stone",
        slug: "mural-rustic-stone",
        title: "Rustic European Stone Arch Texture Wall Mural",
        subtitle:
          "Architectural Faux Stone Composition · 150 PPI Master Resolution",
        product_type: "WALL_MURAL",
        preview_url: "/catalog/mural-rustic-stone.jpg",
        master_path: `${cwd}/data/masters/wallpaper/mural-rustic-stone.tif`,
        repeat_in: 0,
        aspect_ratio: 1.25,
        default_w_in: 80,
        default_h_in: 64,
        tags: JSON.stringify([
          "faux stone mural",
          "rustic brick wall",
          "european stone arch",
          "textured wall mural",
          "mediterranean decor",
          "kitchen accent wall",
          "dining room mural",
          "peel and stick stone",
          "3m scotchcal vinyl",
          "old world wall art",
          "custom wall covering",
          "vintage stone look",
          "removable wall mural",
        ]),
        ai_disclosure: 1,
        created_at: nowTs,
      },
      {
        id: "prod-seamless-branch",
        slug: "seamless-branch",
        title: "Botanical Woodland Branch Repeating Roll Wallpaper",
        subtitle:
          "Sold by the Roll · 23\" Usable Width (24\" Physical Panel with 1\" Overlap)",
        product_type: "SEAMLESS_ROLL",
        preview_url: "/catalog/seamless-branch.jpg",
        master_path: `${cwd}/data/masters/wallpaper/seamless-branch.tif`,
        repeat_in: 24.0,
        aspect_ratio: 1.0,
        default_w_in: 100,
        default_h_in: 96,
        tags: JSON.stringify([
          "botanical wallpaper",
          "branch pattern roll",
          "seamless wallpaper",
          "woodland foliage",
          "peel and stick roll",
          "23 inch roll width",
          "nursery wallpaper",
          "neutral leaf print",
          "repeating wall roll",
          "textured fabric roll",
          "nonwoven wallpaper",
          "cottagecore wall",
          "modern botanical",
        ]),
        ai_disclosure: 1,
        created_at: nowTs,
      },
      {
        id: "prod-seamless-cream",
        slug: "seamless-cream",
        title: "Cream Heritage Floral Trellis Seamless Wallpaper Roll",
        subtitle:
          "Sold by the Roll · True 24\"×24\" Pattern Repeat · 23\" Net Coverage",
        product_type: "SEAMLESS_ROLL",
        preview_url: "/catalog/seamless-cream.jpg",
        master_path: `${cwd}/data/masters/wallpaper/seamless-cream.tif`,
        repeat_in: 24.0,
        aspect_ratio: 1.0,
        default_w_in: 90,
        default_h_in: 100,
        tags: JSON.stringify([
          "cream floral roll",
          "heritage wallpaper",
          "vintage trellis wall",
          "seamless pattern",
          "peel and stick roll",
          "grandmillennial",
          "bedroom wallpaper",
          "powder room roll",
          "3m smooth vinyl",
          "custom height roll",
          "traditional damask",
          "warm neutral wall",
          "removable roll",
        ]),
        ai_disclosure: 1,
        created_at: nowTs,
      },
      {
        id: "prod-wood-cars",
        slug: "wood-cars-marley",
        title: "Racing Crew Personalized Kids Room Wooden Name Sign",
        subtitle:
          "Textured Print on 6 mm Laser-Cut Wood · Black Edges & Backing · Indoor Use",
        product_type: "WOOD_SIGN",
        preview_url: "/catalog/wood-cars-marley.jpg",
        master_path: `${cwd}/data/masters/wood/wood-cars-marley.png`,
        repeat_in: 0,
        aspect_ratio: 1.59,
        default_w_in: 18,
        default_h_in: 11.3,
        tags: JSON.stringify([
          "custom name sign",
          "racing car room decor",
          "kids wall decor",
          "personalized sign",
          "boys bedroom sign",
          "nursery wall name",
          "laser cut wood sign",
          "custom text plaque",
          "textured wood art",
          "birthday gift kids",
          "playroom wall sign",
          "checkered flag sign",
          "custom room sign",
        ]),
        ai_disclosure: 1,
        created_at: nowTs,
      },
      {
        id: "prod-wood-brooklyn",
        slug: "wood-brooklyn",
        title: "Adventure Squad Personalized Custom Name Wall Decor",
        subtitle:
          "Single-Piece Silhouette · Custom Name & Size (12\"–46\" Width)",
        product_type: "WOOD_SIGN",
        preview_url: "/catalog/wood-brooklyn.jpg",
        master_path: `${cwd}/data/masters/wood/wood-brooklyn.png`,
        repeat_in: 0,
        aspect_ratio: 1.54,
        default_w_in: 20,
        default_h_in: 13.0,
        tags: JSON.stringify([
          "personalized wall art",
          "custom kids name",
          "character name sign",
          "nursery name plaque",
          "laser cut silhouette",
          "textured print sign",
          "custom bedroom decor",
          "children room sign",
          "gift for kid room",
          "custom font wall art",
          "indoor wood decor",
          "name cutout sign",
          "made in houston tx",
        ]),
        ai_disclosure: 1,
        created_at: nowTs,
      },
    ];

    const insertProd = d.prepare(`
      INSERT INTO products (
        id, slug, title, subtitle, product_type, preview_url, master_path,
        repeat_in, aspect_ratio, default_w_in, default_h_in, tags, ai_disclosure, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const p of seedProducts) {
      insertProd.run(
        p.id,
        p.slug,
        p.title,
        p.subtitle,
        p.product_type,
        p.preview_url,
        p.master_path,
        p.repeat_in,
        p.aspect_ratio,
        p.default_w_in,
        p.default_h_in,
        p.tags,
        p.ai_disclosure,
        p.created_at
      );
    }
  }

  // Upgrade existing databases with Sticker & Poster catalog items if missing
  const stickerPosterCount = d
    .prepare(
      "SELECT COUNT(*) as c FROM products WHERE product_type IN ('STICKER', 'POSTER')"
    )
    .get() as { c: number };
  if (stickerPosterCount.c === 0) {
    const nowTs = Math.floor(Date.now() / 1000);
    const cwd = process.cwd().replace(/\\/g, "/");
    const extraProducts: ProductRecord[] = [
      {
        id: "prod-sticker-diecut",
        slug: "sticker-custom-diecut",
        title: "Custom Die-Cut & Kiss-Cut Vinyl Sticker Sheet",
        subtitle:
          "3M Vinyl with Vector CutContour Path · 300 PPI Waterproof Print",
        product_type: "STICKER",
        preview_url: "/catalog/wood-cars-marley.jpg",
        master_path: `${cwd}/data/masters/wood/wood-cars-marley.png`,
        repeat_in: 0,
        aspect_ratio: 1.0,
        default_w_in: 12,
        default_h_in: 12,
        tags: JSON.stringify([
          "custom vinyl sticker",
          "die cut sticker",
          "kiss cut sheet",
          "waterproof sticker",
        ]),
        ai_disclosure: 1,
        created_at: nowTs + 1,
      },
      {
        id: "prod-sticker-decal",
        slug: "sticker-wall-decal",
        title: "Kids Room & Nursery Peel & Stick Wall Decal Sticker",
        subtitle: "Removable Contour-Cut Wall Sticker · Custom Sizes",
        product_type: "STICKER",
        preview_url: "/catalog/wood-brooklyn.jpg",
        master_path: `${cwd}/data/masters/wood/wood-brooklyn.png`,
        repeat_in: 0,
        aspect_ratio: 1.5,
        default_w_in: 24,
        default_h_in: 16,
        tags: JSON.stringify([
          "wall decal sticker",
          "peel and stick decal",
          "nursery sticker",
          "contour cut decal",
        ]),
        ai_disclosure: 1,
        created_at: nowTs + 2,
      },
      {
        id: "prod-poster-baroque",
        slug: "poster-fine-art-baroque",
        title: "Museum-Grade Fine Art Matte Poster (200 gsm)",
        subtitle: "Archival 300 PPI Giclée Print · Standard & Custom Sizes",
        product_type: "POSTER",
        preview_url: "/catalog/mural-italian-baroque.jpg",
        master_path: `${cwd}/data/masters/wallpaper/mural-italian-baroque.tif`,
        repeat_in: 0,
        aspect_ratio: 0.667,
        default_w_in: 24,
        default_h_in: 36,
        tags: JSON.stringify([
          "fine art poster",
          "matte museum poster",
          "giclee wall print",
          "baroque art poster",
        ]),
        ai_disclosure: 1,
        created_at: nowTs + 3,
      },
      {
        id: "prod-poster-heron",
        slug: "poster-botanical-heron",
        title: "Sage Heron Botanical Gallery Satin Art Poster",
        subtitle: "300 PPI Gallery Poster Print · Ready for Framing",
        product_type: "POSTER",
        preview_url: "/catalog/mural-sage-heron.jpg",
        master_path: `${cwd}/data/masters/wallpaper/mural-sage-heron.tif`,
        repeat_in: 0,
        aspect_ratio: 0.75,
        default_w_in: 18,
        default_h_in: 24,
        tags: JSON.stringify([
          "botanical poster",
          "satin art print",
          "gallery wall poster",
          "heron illustration print",
        ]),
        ai_disclosure: 1,
        created_at: nowTs + 4,
      },
    ];

    const insertExtra = d.prepare(`
      INSERT OR IGNORE INTO products (
        id, slug, title, subtitle, product_type, preview_url, master_path,
        repeat_in, aspect_ratio, default_w_in, default_h_in, tags, ai_disclosure, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const p of extraProducts) {
      insertExtra.run(
        p.id,
        p.slug,
        p.title,
        p.subtitle,
        p.product_type,
        p.preview_url,
        p.master_path,
        p.repeat_in,
        p.aspect_ratio,
        p.default_w_in,
        p.default_h_in,
        p.tags,
        p.ai_disclosure,
        p.created_at
      );
    }
  }

  // Seed default pricing config & integration settings
  const hasPricing = d
    .prepare("SELECT value FROM settings WHERE key = 'pricing_config'")
    .get();
  if (!hasPricing) {
    d.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(
      "pricing_config",
      JSON.stringify(DEFAULT_PRICING_CONFIG)
    );
  }

  const hasIntegrations = d
    .prepare("SELECT value FROM settings WHERE key = 'integrations'")
    .get();
  if (!hasIntegrations) {
    const defaultInt: IntegrationSettings = {
      shop_name: "AlpWallStudio",
      sender_name: "A Professional Print Workshop",
      sender_company: "SOPHESTIA TX / KAYRAPRINTS",
      sender_phone: "00905322659747",
      sender_street1: "5929 QUEENSLOCH DR",
      sender_city: "HOUSTON",
      sender_state: "TX",
      sender_zip: "77096-4800",
      sender_country: "US",
      goshippo_api_token: process.env.GOSHIPPO_API_TOKEN ?? "",
      shipstation_api_key: process.env.SHIPSTATION_API_KEY ?? "",
      shipstation_api_secret: process.env.SHIPSTATION_API_SECRET ?? "",
      stripe_secret_key: process.env.STRIPE_SECRET_KEY ?? "",
      stripe_publishable_key: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "",
      stripe_webhook_secret: process.env.STRIPE_WEBHOOK_SECRET ?? "",
    };
    d.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(
      "integrations",
      JSON.stringify(defaultInt)
    );
  }

  // Seed initial sample orders matching the real PDFs in Downloads
  const orderCount = d.prepare("SELECT COUNT(*) as c FROM orders").get() as {
    c: number;
  };
  if (orderCount.c === 0) {
    const nowTs = Math.floor(Date.now() / 1000);
    const insertOrd = d.prepare(`
      INSERT INTO orders (
        id, order_number, source_channel, shop_name, buyer_name, buyer_email,
        shipping_name, shipping_street1, shipping_city, shipping_state, shipping_zip, shipping_country,
        product_id, product_type, item_title, material, is_sample,
        customer_w_in, customer_h_in, prod_w_in, prod_h_in, rolls_count, quantity,
        crop_x, crop_y, personalization_text, saturation_boost, total_usd,
        payment_status, payment_method, stage, ship_by_date, order_date, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // 1. Custom 90"x64" Mural order -> automatically calculated as 92"x64" (4 x 23" panels)
    insertOrd.run(
      "ORD-4233709160",
      "4233709160",
      "GOSHIPPO_ETSY",
      "AlpWallStudio",
      "Rosemary Sparks",
      "rosegrace47810@gmail.com",
      "Rosemary Sparks",
      "110 Powe Dr.",
      "WINCHESTER",
      "KY",
      "40391-2905",
      "US",
      "prod-mural-baroque",
      "WALL_MURAL",
      "Italian Baroque Trompe L'oeil Wall Mural with Flowing Clouds",
      "textured_peel_stick",
      0,
      90,
      64,
      92,
      64,
      4,
      1,
      0.5,
      0.5,
      "",
      15,
      242.0,
      "PAID",
      "Paid via Etsy Payments (GoShippo Sync)",
      "NEW",
      "Nov 27, 2026",
      "Nov 16, 2026",
      nowTs - 3600
    );

    // 2. Sample 20"x15" Seamless Wallpaper order (Catherine Mis from Downloads receipt)
    insertOrd.run(
      "ORD-4235993880",
      "4235993880",
      "GOSHIPPO_ETSY",
      "AlpWallStudio",
      "Catherine Mis",
      "cjmis@example.com",
      "Catherine Mis",
      "58 S Maple St",
      "WESTFIELD",
      "MA",
      "01085",
      "US",
      "prod-seamless-branch",
      "SEAMLESS_ROLL",
      "Coastal Botanical Wallpaper, Blue Sea Fans and Sage Seagrass on Ivory",
      "textured_peel_stick",
      1,
      20,
      15,
      20,
      15,
      1,
      2,
      0.5,
      0.5,
      "",
      15,
      38.0,
      "PAID",
      "Paid via Etsy Payments (GoShippo Sync)",
      "NEW",
      "Nov 30, 2026",
      "Nov 16, 2026",
      nowTs - 7200
    );

    // 3. Personalized 6mm MDF Wood Sign order (MARLEY 18" Cars Theme)
    insertOrd.run(
      "ORD-42388104",
      "42388104",
      "STOREFRONT_STRIPE",
      "AlpWallStudio",
      "Phillip Kale",
      "pkale@example.com",
      "PHILLIP KALE",
      "2322 ALLIGATOR PL",
      "HAMER",
      "SC",
      "29547-7350",
      "US",
      "prod-wood-cars",
      "WOOD_SIGN",
      "Racing Crew Personalized Kids Room Wooden Name Sign",
      "mdf_6mm",
      0,
      18,
      11.3,
      18,
      11.3,
      1,
      1,
      0.5,
      0.5,
      "MARLEY",
      15,
      64.5,
      "PAID",
      "Paid via Stripe Checkout",
      "NEW",
      "Nov 28, 2026",
      "Nov 17, 2026",
      nowTs - 1800
    );
  }
}

export function getProducts(): ProductRecord[] {
  const d = getDb();
  return d
    .prepare("SELECT * FROM products ORDER BY created_at ASC")
    .all() as unknown as ProductRecord[];
}

export function getProductByIdOrSlug(idOrSlug: string): ProductRecord | undefined {
  const d = getDb();
  return d
    .prepare("SELECT * FROM products WHERE id = ? OR slug = ?")
    .get(idOrSlug, idOrSlug) as unknown as ProductRecord | undefined;
}

export function createProduct(prod: ProductRecord): ProductRecord {
  const d = getDb();
  const skuVal = (prod.sku || deriveDefaultProductSku(prod.slug)).trim().toUpperCase();
  const aliasesVal = prod.sku_aliases ?? "[]";
  d.prepare(
    `INSERT INTO products (
      id, slug, title, subtitle, product_type, preview_url, master_path,
      repeat_in, aspect_ratio, default_w_in, default_h_in, tags, ai_disclosure,
      sku, sku_aliases, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    prod.id,
    prod.slug,
    prod.title,
    prod.subtitle,
    prod.product_type,
    prod.preview_url,
    prod.master_path,
    prod.repeat_in,
    prod.aspect_ratio,
    prod.default_w_in,
    prod.default_h_in,
    prod.tags,
    prod.ai_disclosure,
    skuVal,
    aliasesVal,
    prod.created_at
  );
  return getProductByIdOrSlug(prod.id)!;
}

export function updateProduct(
  id: string,
  patch: Partial<Omit<ProductRecord, "id" | "created_at">>
): ProductRecord | undefined {
  const existing = getProductByIdOrSlug(id);
  if (!existing) return undefined;
  const next = { ...existing, ...patch };
  const skuVal = (next.sku || deriveDefaultProductSku(next.slug)).trim().toUpperCase();
  const aliasesVal = next.sku_aliases ?? "[]";
  const d = getDb();
  d.prepare(
    `UPDATE products
     SET slug = ?, title = ?, subtitle = ?, product_type = ?, preview_url = ?,
         master_path = ?, repeat_in = ?, aspect_ratio = ?, default_w_in = ?,
         default_h_in = ?, tags = ?, ai_disclosure = ?, sku = ?, sku_aliases = ?
     WHERE id = ?`
  ).run(
    next.slug,
    next.title,
    next.subtitle,
    next.product_type,
    next.preview_url,
    next.master_path,
    next.repeat_in,
    next.aspect_ratio,
    next.default_w_in,
    next.default_h_in,
    next.tags,
    next.ai_disclosure,
    skuVal,
    aliasesVal,
    existing.id
  );
  return getProductByIdOrSlug(existing.id);
}

export function deleteProduct(id: string): boolean {
  const d = getDb();
  const res = d.prepare("DELETE FROM products WHERE id = ?").run(id);
  return Number(res.changes ?? 0) > 0;
}

function hydrateOrders(d: DatabaseSync, rows: OrderRecord[]): OrderRecord[] {
  if (rows.length === 0) return rows;
  const allItems = d
    .prepare("SELECT * FROM order_items ORDER BY item_index ASC, created_at ASC")
    .all() as unknown as OrderItemRecord[];
  const allShipments = d
    .prepare("SELECT * FROM order_shipments ORDER BY created_at ASC")
    .all() as unknown as OrderShipmentRecord[];

  const itemMap = new Map<string, OrderItemRecord[]>();
  for (const item of allItems) {
    const arr = itemMap.get(item.order_id);
    if (arr) arr.push(item);
    else itemMap.set(item.order_id, [item]);
  }
  const shipMap = new Map<string, OrderShipmentRecord[]>();
  for (const s of allShipments) {
    const arr = shipMap.get(s.order_id);
    if (arr) arr.push(s);
    else shipMap.set(s.order_id, [s]);
  }

  return rows.map((ord) => {
    const items = itemMap.get(ord.id) ?? [];
    const shipments = shipMap.get(ord.id) ?? [];
    return {
      ...ord,
      item_count: items.length || ord.item_count || 1,
      items,
      shipments,
    };
  });
}

export function getOrders(): OrderRecord[] {
  const d = getDb();
  const rows = d
    .prepare("SELECT * FROM orders ORDER BY created_at DESC")
    .all() as unknown as OrderRecord[];
  return hydrateOrders(d, rows);
}

export function getOrderById(id: string): OrderRecord | undefined {
  const d = getDb();
  const row = d
    .prepare("SELECT * FROM orders WHERE id = ?")
    .get(id) as unknown as OrderRecord | undefined;
  if (!row) return undefined;
  const items = d
    .prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY item_index ASC")
    .all(row.id) as unknown as OrderItemRecord[];
  const shipments = d
    .prepare("SELECT * FROM order_shipments WHERE order_id = ? ORDER BY created_at ASC")
    .all(row.id) as unknown as OrderShipmentRecord[];
  return {
    ...row,
    item_count: items.length || row.item_count || 1,
    items,
    shipments,
  };
}

export function getCatalogVariants(): CatalogVariantRecord[] {
  const d = getDb();
  return d
    .prepare("SELECT * FROM catalog_variants ORDER BY category ASC, width_in DESC, sku ASC")
    .all() as unknown as CatalogVariantRecord[];
}

export function getCatalogVariantBySku(sku: string): CatalogVariantRecord | undefined {
  const d = getDb();
  return d
    .prepare("SELECT * FROM catalog_variants WHERE LOWER(sku) = LOWER(?)")
    .get(sku.trim()) as unknown as CatalogVariantRecord | undefined;
}

export function upsertCatalogVariant(
  variant: Omit<CatalogVariantRecord, "created_at" | "updated_at">
): CatalogVariantRecord {
  const d = getDb();
  const nowTs = Math.floor(Date.now() / 1000);
  d.prepare(
    `INSERT INTO catalog_variants (
      id, sku, base_product_name, category, product_type, material, size_label,
      width_in, height_in, is_sample,
      price_bronze_usd, price_silver_usd, price_gold_usd, price_platinum_usd,
      unit_cost, cost_currency, facility, linked_product_id, mockup_label,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(sku) DO UPDATE SET
      base_product_name = excluded.base_product_name,
      category = excluded.category,
      product_type = excluded.product_type,
      material = excluded.material,
      size_label = excluded.size_label,
      width_in = excluded.width_in,
      height_in = excluded.height_in,
      is_sample = excluded.is_sample,
      price_bronze_usd = excluded.price_bronze_usd,
      price_silver_usd = excluded.price_silver_usd,
      price_gold_usd = excluded.price_gold_usd,
      price_platinum_usd = excluded.price_platinum_usd,
      unit_cost = excluded.unit_cost,
      cost_currency = excluded.cost_currency,
      facility = excluded.facility,
      linked_product_id = excluded.linked_product_id,
      mockup_label = excluded.mockup_label,
      updated_at = excluded.updated_at`
  ).run(
    variant.id,
    variant.sku,
    variant.base_product_name,
    variant.category,
    variant.product_type,
    variant.material,
    variant.size_label,
    variant.width_in,
    variant.height_in,
    variant.is_sample,
    variant.price_bronze_usd,
    variant.price_silver_usd,
    variant.price_gold_usd,
    variant.price_platinum_usd,
    variant.unit_cost,
    variant.cost_currency,
    variant.facility,
    variant.linked_product_id,
    variant.mockup_label,
    nowTs,
    nowTs
  );
  return getCatalogVariantBySku(variant.sku)!;
}

export function bulkUpdateCatalogVariants(
  ids: string[],
  patch: {
    unit_cost?: number;
    cost_currency?: CostCurrency;
    priceMultiplier?: number;
    facility?: FacilityCode;
    linked_product_id?: string | null;
  }
): number {
  const d = getDb();
  const nowTs = Math.floor(Date.now() / 1000);
  const selectOne = d.prepare("SELECT * FROM catalog_variants WHERE id = ?");
  const updateOne = d.prepare(
    `UPDATE catalog_variants
     SET price_bronze_usd = ?, price_silver_usd = ?, price_gold_usd = ?,
         price_platinum_usd = ?, unit_cost = ?, cost_currency = ?,
         facility = ?, linked_product_id = ?, updated_at = ?
     WHERE id = ?`
  );
  let updated = 0;
  for (const id of ids) {
    const cur = selectOne.get(id) as unknown as CatalogVariantRecord | undefined;
    if (!cur) continue;
    const mult = patch.priceMultiplier ?? 1;
    updateOne.run(
      Number((cur.price_bronze_usd * mult).toFixed(2)),
      Number((cur.price_silver_usd * mult).toFixed(2)),
      Number((cur.price_gold_usd * mult).toFixed(2)),
      Number((cur.price_platinum_usd * mult).toFixed(2)),
      patch.unit_cost !== undefined ? patch.unit_cost : cur.unit_cost,
      patch.cost_currency ?? cur.cost_currency,
      patch.facility ?? cur.facility,
      patch.linked_product_id !== undefined ? patch.linked_product_id : cur.linked_product_id,
      nowTs,
      id
    );
    updated++;
  }
  return updated;
}

export function deleteCatalogVariant(id: string): boolean {
  const d = getDb();
  const res = d.prepare("DELETE FROM catalog_variants WHERE id = ?").run(id);
  return Number(res.changes ?? 0) > 0;
}

export function getChannelMappings(): ChannelMappingRecord[] {
  const d = getDb();
  return d
    .prepare("SELECT * FROM channel_mappings ORDER BY created_at DESC")
    .all() as unknown as ChannelMappingRecord[];
}

export function upsertChannelMapping(mapping: {
  id?: string;
  channel: string;
  match_type: "SKU" | "LISTING_ID" | "TITLE_VARIATION";
  match_key: string;
  product_id: string;
  variant_sku?: string | null;
  notes?: string;
}): ChannelMappingRecord {
  const d = getDb();
  const nowTs = Math.floor(Date.now() / 1000);
  const id = mapping.id || `map-${nowTs}-${Math.random().toString(36).slice(2, 7)}`;
  d.prepare(
    `INSERT INTO channel_mappings (
      id, channel, match_type, match_key, product_id, variant_sku, notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(match_type, match_key) DO UPDATE SET
      channel = excluded.channel,
      product_id = excluded.product_id,
      variant_sku = excluded.variant_sku,
      notes = excluded.notes`
  ).run(
    id,
    mapping.channel,
    mapping.match_type,
    mapping.match_key,
    mapping.product_id,
    mapping.variant_sku ?? null,
    mapping.notes ?? "",
    nowTs
  );
  return d
    .prepare("SELECT * FROM channel_mappings WHERE match_type = ? AND match_key = ?")
    .get(mapping.match_type, mapping.match_key) as unknown as ChannelMappingRecord;
}

export function deleteChannelMapping(id: string): boolean {
  const d = getDb();
  const res = d.prepare("DELETE FROM channel_mappings WHERE id = ?").run(id);
  return Number(res.changes ?? 0) > 0;
}

export function getOrderItems(orderId: string): OrderItemRecord[] {
  const d = getDb();
  return d
    .prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY item_index ASC")
    .all(orderId) as unknown as OrderItemRecord[];
}

export function insertOrderItem(item: OrderItemRecord): void {
  const d = getDb();
  d.prepare(
    `INSERT OR REPLACE INTO order_items (
      id, order_id, item_index, ordered_sku, external_listing_id, variant_sku,
      product_id, sku_match_status, product_type, item_title, variation_text,
      material, is_sample, customer_w_in, customer_h_in, prod_w_in, prod_h_in,
      rolls_count, quantity, personalization_text, unit_price_usd, unit_cost,
      cost_currency, facility, print_file, raster_file, preview_file, qc_summary_json,
      stage, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    item.id,
    item.order_id,
    item.item_index,
    item.ordered_sku,
    item.external_listing_id,
    item.variant_sku,
    item.product_id,
    item.sku_match_status,
    item.product_type,
    item.item_title,
    item.variation_text,
    item.material,
    item.is_sample,
    item.customer_w_in,
    item.customer_h_in,
    item.prod_w_in,
    item.prod_h_in,
    item.rolls_count,
    item.quantity,
    item.personalization_text,
    item.unit_price_usd,
    item.unit_cost,
    item.cost_currency,
    item.facility,
    item.print_file,
    item.raster_file,
    item.preview_file,
    item.qc_summary_json,
    item.stage,
    item.created_at
  );
}

export function computeAggregateSkuStatus(items: OrderItemRecord[]): SkuMatchStatus {
  if (items.some((i) => i.sku_match_status === "UNMATCHED")) return "UNMATCHED";
  if (items.some((i) => i.sku_match_status === "SUGGESTED")) return "SUGGESTED";
  if (items.some((i) => i.sku_match_status === "MANUAL")) return "MANUAL";
  return items[0]?.sku_match_status ?? "EXACT";
}

export function recomputeOrderMatchSummary(orderId: string): void {
  const d = getDb();
  const items = getOrderItems(orderId);
  if (items.length === 0) return;
  const aggStatus = computeAggregateSkuStatus(items);
  const primary = items[0];
  d.prepare(
    `UPDATE orders
     SET sku_match_status = ?, item_count = ?, product_id = ?, product_type = ?,
         material = ?, matched_variant_sku = ?
     WHERE id = ?`
  ).run(
    aggStatus,
    items.length,
    primary.product_id,
    primary.product_type,
    primary.material,
    primary.variant_sku,
    orderId
  );
}

export function getOrderShipments(orderId: string): OrderShipmentRecord[] {
  const d = getDb();
  return d
    .prepare("SELECT * FROM order_shipments WHERE order_id = ? ORDER BY created_at ASC")
    .all(orderId) as unknown as OrderShipmentRecord[];
}

export function insertOrderShipment(shipment: OrderShipmentRecord): void {
  const d = getDb();
  d.prepare(
    `INSERT OR REPLACE INTO order_shipments (
      id, order_id, facility, item_ids_json, carrier, tracking_number,
      label_file, goshippo_transaction_id, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    shipment.id,
    shipment.order_id,
    shipment.facility,
    shipment.item_ids_json,
    shipment.carrier,
    shipment.tracking_number,
    shipment.label_file,
    shipment.goshippo_transaction_id,
    shipment.status,
    shipment.created_at
  );
}

export function createJob(params: {
  id: string;
  kind: string;
  order_id: string | null;
  message: string;
  payload_json: string;
}): JobRecord {
  const d = getDb();
  const now = Math.floor(Date.now() / 1000);
  d.prepare(
    `INSERT INTO jobs (id, kind, order_id, status, progress, message, payload_json, attempts, created_at, updated_at)
     VALUES (?, ?, ?, 'QUEUED', 0, ?, ?, 0, ?, ?)`
  ).run(
    params.id,
    params.kind,
    params.order_id,
    params.message,
    params.payload_json,
    now,
    now
  );
  return getJobById(params.id)!;
}

export function updateJob(
  id: string,
  patch: Partial<
    Pick<
      JobRecord,
      "status" | "progress" | "message" | "result_json" | "error_text" | "attempts"
    >
  >
): JobRecord | undefined {
  const existing = getJobById(id);
  if (!existing) return undefined;
  const now = Math.floor(Date.now() / 1000);
  const d = getDb();
  d.prepare(
    `UPDATE jobs
     SET status = ?, progress = ?, message = ?, result_json = ?, error_text = ?, attempts = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    patch.status ?? existing.status,
    patch.progress ?? existing.progress,
    patch.message ?? existing.message,
    patch.result_json !== undefined ? patch.result_json : existing.result_json,
    patch.error_text !== undefined ? patch.error_text : existing.error_text,
    patch.attempts ?? existing.attempts,
    now,
    id
  );
  return getJobById(id);
}

export function getJobById(id: string): JobRecord | undefined {
  const d = getDb();
  return d
    .prepare("SELECT * FROM jobs WHERE id = ?")
    .get(id) as unknown as JobRecord | undefined;
}

export function getJobs(limit = 40): JobRecord[] {
  const d = getDb();
  return d
    .prepare("SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?")
    .all(limit) as unknown as JobRecord[];
}

export function clearCompletedJobs(): number {
  const d = getDb();
  const res = d
    .prepare("DELETE FROM jobs WHERE status IN ('COMPLETED', 'FAILED')")
    .run();
  return Number(res.changes ?? 0);
}

export function getPricingConfig(): PricingFormulaConfig {
  const d = getDb();
  const row = d
    .prepare("SELECT value FROM settings WHERE key = 'pricing_config'")
    .get() as { value: string } | undefined;
  if (!row) return DEFAULT_PRICING_CONFIG;
  try {
    const parsed = JSON.parse(row.value) as Partial<PricingFormulaConfig>;
    return {
      ...DEFAULT_PRICING_CONFIG,
      ...parsed,
      materialMultipliers: {
        ...DEFAULT_PRICING_CONFIG.materialMultipliers,
        ...(parsed.materialMultipliers ?? {}),
      },
      cogs: {
        ...DEFAULT_COGS_CONFIG,
        ...(parsed.cogs ?? {}),
      },
    };
  } catch {
    return DEFAULT_PRICING_CONFIG;
  }
}

export function savePricingConfig(cfg: PricingFormulaConfig): void {
  const d = getDb();
  d.prepare(
    "INSERT INTO settings (key, value) VALUES ('pricing_config', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(JSON.stringify(cfg));
}

export const ALLOWED_ORDER_STAGES = [
  "NEW",
  "FILES_GENERATED",
  "UPLOADED_KAYRAPRINTS",
  "LABEL_CREATED",
  "SHIPPED",
] as const;

export type OrderStage = (typeof ALLOWED_ORDER_STAGES)[number];

export const SECRET_SETTING_KEYS = [
  "goshippo_api_token",
  "shipstation_api_secret",
  "stripe_secret_key",
  "stripe_webhook_secret",
] as const;

export type SecretSettingKey = (typeof SECRET_SETTING_KEYS)[number];

export interface MaskedIntegrationSettings extends IntegrationSettings {
  secretStatus: Record<SecretSettingKey, boolean>;
}

export function formatShortUsDate(date: Date): string {
  const valid = Number.isNaN(date.getTime()) ? new Date() : date;
  return valid.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function getOrderDatePair(
  baseDate?: Date,
  leadDays = 10
): { orderDate: string; shipByDate: string } {
  const base =
    baseDate && !Number.isNaN(baseDate.getTime()) ? baseDate : new Date();
  const shipBy = new Date(base.getTime() + leadDays * 24 * 60 * 60 * 1000);
  return {
    orderDate: formatShortUsDate(base),
    shipByDate: formatShortUsDate(shipBy),
  };
}

export function getDefaultIntegrationSettings(): IntegrationSettings {
  return {
    shop_name: "AlpWallStudio",
    sender_name: "A Professional Print Workshop",
    sender_company: "SOPHESTIA TX / KAYRAPRINTS",
    sender_phone: "00905322659747",
    sender_street1: "5929 QUEENSLOCH DR",
    sender_city: "HOUSTON",
    sender_state: "TX",
    sender_zip: "77096-4800",
    sender_country: "US",
    goshippo_api_token: process.env.GOSHIPPO_API_TOKEN ?? "",
    shipstation_api_key: process.env.SHIPSTATION_API_KEY ?? "",
    shipstation_api_secret: process.env.SHIPSTATION_API_SECRET ?? "",
    stripe_secret_key: process.env.STRIPE_SECRET_KEY ?? "",
    stripe_publishable_key: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "",
    stripe_webhook_secret: process.env.STRIPE_WEBHOOK_SECRET ?? "",
  };
}

export function maskSecretValue(val: string): string {
  const trimmed = (val ?? "").trim();
  if (!trimmed) return "";
  if (trimmed.length <= 4) return "••••••••";
  return `••••••••${trimmed.slice(-4)}`;
}

export function maskIntegrationSettings(
  settings: IntegrationSettings
): MaskedIntegrationSettings {
  return {
    ...settings,
    goshippo_api_token: maskSecretValue(settings.goshippo_api_token),
    shipstation_api_secret: maskSecretValue(settings.shipstation_api_secret),
    stripe_secret_key: maskSecretValue(settings.stripe_secret_key),
    stripe_webhook_secret: maskSecretValue(settings.stripe_webhook_secret),
    secretStatus: {
      goshippo_api_token: Boolean(settings.goshippo_api_token?.trim()),
      shipstation_api_secret: Boolean(settings.shipstation_api_secret?.trim()),
      stripe_secret_key: Boolean(settings.stripe_secret_key?.trim()),
      stripe_webhook_secret: Boolean(settings.stripe_webhook_secret?.trim()),
    },
  };
}

export function mergeIntegrationSettings(
  existing: IntegrationSettings,
  incoming: Partial<IntegrationSettings>
): IntegrationSettings {
  const merged: IntegrationSettings = {
    shop_name: incoming.shop_name ?? existing.shop_name,
    sender_name: incoming.sender_name ?? existing.sender_name,
    sender_company: incoming.sender_company ?? existing.sender_company,
    sender_phone: incoming.sender_phone ?? existing.sender_phone,
    sender_street1: incoming.sender_street1 ?? existing.sender_street1,
    sender_city: incoming.sender_city ?? existing.sender_city,
    sender_state: incoming.sender_state ?? existing.sender_state,
    sender_zip: incoming.sender_zip ?? existing.sender_zip,
    sender_country: incoming.sender_country ?? existing.sender_country,
    goshippo_api_token: existing.goshippo_api_token,
    shipstation_api_key:
      incoming.shipstation_api_key ?? existing.shipstation_api_key,
    shipstation_api_secret: existing.shipstation_api_secret,
    stripe_secret_key: existing.stripe_secret_key,
    stripe_publishable_key:
      incoming.stripe_publishable_key ?? existing.stripe_publishable_key,
    stripe_webhook_secret: existing.stripe_webhook_secret,
  };

  for (const key of SECRET_SETTING_KEYS) {
    const val = incoming[key];
    if (typeof val === "string") {
      if (val.startsWith("••••")) {
        merged[key] = existing[key];
      } else {
        merged[key] = val.trim();
      }
    }
  }

  return merged;
}

export function getIntegrationSettings(): IntegrationSettings {
  const defaults = getDefaultIntegrationSettings();
  const d = getDb();
  const row = d
    .prepare("SELECT value FROM settings WHERE key = 'integrations'")
    .get() as { value: string } | undefined;
  if (!row) return defaults;
  try {
    const parsed = {
      ...defaults,
      ...(JSON.parse(row.value) as Partial<IntegrationSettings>),
    };
    for (const key of SECRET_SETTING_KEYS) {
      parsed[key] = decryptSecret(parsed[key]);
    }
    return parsed;
  } catch {
    return defaults;
  }
}

export function saveIntegrationSettings(settings: IntegrationSettings): void {
  const toStore: IntegrationSettings = { ...settings };
  for (const key of SECRET_SETTING_KEYS) {
    toStore[key] = encryptSecret(toStore[key]);
  }
  const d = getDb();
  d.prepare(
    "INSERT INTO settings (key, value) VALUES ('integrations', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(JSON.stringify(toStore));
}

// ---------- SaaS Platform Admin CRUD Helpers (Schema v7) ----------

export function getMerchantAccounts(): MerchantAccountRecord[] {
  const d = getDb();
  return d
    .prepare("SELECT * FROM merchant_accounts ORDER BY created_at DESC")
    .all() as unknown as MerchantAccountRecord[];
}

export function getMerchantById(id: string): MerchantAccountRecord | undefined {
  const d = getDb();
  return d
    .prepare("SELECT * FROM merchant_accounts WHERE id = ?")
    .get(id) as unknown as MerchantAccountRecord | undefined;
}

export function createMerchantAccount(
  m: MerchantAccountRecord
): MerchantAccountRecord {
  const d = getDb();
  d.prepare(
    `INSERT INTO merchant_accounts (
      id, shop_name, owner_name, owner_email, tier, monthly_fee_usd,
      billing_status, account_status, next_due_at, overdue_since, grace_days,
      auto_suspend_enabled, ai_credits_balance, ai_credits_used,
      last_reminder_day, notes, suspended_at, closed_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    m.id,
    m.shop_name,
    m.owner_name,
    m.owner_email,
    m.tier,
    m.monthly_fee_usd,
    m.billing_status,
    m.account_status,
    m.next_due_at,
    m.overdue_since,
    m.grace_days,
    m.auto_suspend_enabled,
    m.ai_credits_balance,
    m.ai_credits_used,
    m.last_reminder_day,
    m.notes,
    m.suspended_at,
    m.closed_at,
    m.created_at
  );
  return getMerchantById(m.id)!;
}

export function updateMerchantAccount(
  id: string,
  patch: Partial<Omit<MerchantAccountRecord, "id" | "created_at">>
): MerchantAccountRecord | undefined {
  const cur = getMerchantById(id);
  if (!cur) return undefined;
  const next: MerchantAccountRecord = { ...cur, ...patch };
  const d = getDb();
  d.prepare(
    `UPDATE merchant_accounts
     SET shop_name = ?, owner_name = ?, owner_email = ?, tier = ?, monthly_fee_usd = ?,
         billing_status = ?, account_status = ?, next_due_at = ?, overdue_since = ?,
         grace_days = ?, auto_suspend_enabled = ?, ai_credits_balance = ?,
         ai_credits_used = ?, last_reminder_day = ?, notes = ?,
         suspended_at = ?, closed_at = ?
     WHERE id = ?`
  ).run(
    next.shop_name,
    next.owner_name,
    next.owner_email,
    next.tier,
    next.monthly_fee_usd,
    next.billing_status,
    next.account_status,
    next.next_due_at,
    next.overdue_since,
    next.grace_days,
    next.auto_suspend_enabled,
    next.ai_credits_balance,
    next.ai_credits_used,
    next.last_reminder_day,
    next.notes,
    next.suspended_at,
    next.closed_at,
    id
  );
  return getMerchantById(id);
}

export function deleteMerchantAccountCascade(id: string): boolean {
  const d = getDb();
  d.prepare("DELETE FROM merchant_payments WHERE merchant_id = ?").run(id);
  d.prepare("DELETE FROM ai_credit_ledger WHERE merchant_id = ?").run(id);
  d.prepare("DELETE FROM email_logs WHERE merchant_id = ?").run(id);
  const res = d.prepare("DELETE FROM merchant_accounts WHERE id = ?").run(id);
  return Number(res.changes ?? 0) > 0;
}

export function getMerchantPayments(
  merchantId?: string
): MerchantPaymentRecord[] {
  const d = getDb();
  if (merchantId) {
    return d
      .prepare(
        "SELECT * FROM merchant_payments WHERE merchant_id = ? ORDER BY payment_date DESC, created_at DESC"
      )
      .all(merchantId) as unknown as MerchantPaymentRecord[];
  }
  return d
    .prepare(
      "SELECT * FROM merchant_payments ORDER BY payment_date DESC, created_at DESC"
    )
    .all() as unknown as MerchantPaymentRecord[];
}

export function insertMerchantPayment(
  pay: MerchantPaymentRecord
): MerchantPaymentRecord {
  const d = getDb();
  d.prepare(
    `INSERT INTO merchant_payments (
      id, merchant_id, payment_date, amount_usd, payment_type,
      payment_method, status, reference, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    pay.id,
    pay.merchant_id,
    pay.payment_date,
    pay.amount_usd,
    pay.payment_type,
    pay.payment_method,
    pay.status,
    pay.reference,
    pay.created_at
  );
  return pay;
}

export function getAiToolPricing(): AiToolPricingRecord[] {
  const d = getDb();
  return d
    .prepare("SELECT * FROM ai_tool_pricing ORDER BY name ASC")
    .all() as unknown as AiToolPricingRecord[];
}

export function upsertAiToolPricing(tool: {
  tool_key: string;
  name?: string;
  description?: string;
  credits_per_run: number;
  usd_per_credit: number;
  enabled: number;
}): AiToolPricingRecord {
  const d = getDb();
  const nowTs = Math.floor(Date.now() / 1000);
  const existing = d
    .prepare("SELECT * FROM ai_tool_pricing WHERE tool_key = ?")
    .get(tool.tool_key) as unknown as AiToolPricingRecord | undefined;

  if (existing) {
    d.prepare(
      `UPDATE ai_tool_pricing
       SET name = ?, description = ?, credits_per_run = ?, usd_per_credit = ?, enabled = ?, updated_at = ?
       WHERE tool_key = ?`
    ).run(
      tool.name ?? existing.name,
      tool.description ?? existing.description,
      tool.credits_per_run,
      tool.usd_per_credit,
      tool.enabled,
      nowTs,
      tool.tool_key
    );
  } else {
    d.prepare(
      `INSERT INTO ai_tool_pricing (
        id, tool_key, name, description, credits_per_run, usd_per_credit, enabled, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `ai-${tool.tool_key}`,
      tool.tool_key,
      tool.name || tool.tool_key,
      tool.description || "",
      tool.credits_per_run,
      tool.usd_per_credit,
      tool.enabled,
      nowTs
    );
  }
  return d
    .prepare("SELECT * FROM ai_tool_pricing WHERE tool_key = ?")
    .get(tool.tool_key) as unknown as AiToolPricingRecord;
}

export function getAiCreditLedger(limit = 100): AiCreditLedgerRecord[] {
  const d = getDb();
  return d
    .prepare("SELECT * FROM ai_credit_ledger ORDER BY created_at DESC LIMIT ?")
    .all(limit) as unknown as AiCreditLedgerRecord[];
}

export function insertAiCreditLedger(
  entry: AiCreditLedgerRecord
): AiCreditLedgerRecord {
  const d = getDb();
  d.prepare(
    `INSERT INTO ai_credit_ledger (
      id, merchant_id, tool_key, credits_delta, amount_usd, note, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    entry.id,
    entry.merchant_id,
    entry.tool_key,
    entry.credits_delta,
    entry.amount_usd,
    entry.note,
    entry.created_at
  );
  return entry;
}

export function getEmailTemplates(): EmailTemplateRecord[] {
  const d = getDb();
  return d
    .prepare("SELECT * FROM email_templates ORDER BY template_key ASC")
    .all() as unknown as EmailTemplateRecord[];
}

export function upsertEmailTemplate(tpl: {
  template_key: string;
  subject: string;
  body: string;
  enabled: number;
}): EmailTemplateRecord {
  const d = getDb();
  const nowTs = Math.floor(Date.now() / 1000);
  d.prepare(
    `INSERT INTO email_templates (id, template_key, subject, body, enabled, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(template_key) DO UPDATE SET
       subject = excluded.subject,
       body = excluded.body,
       enabled = excluded.enabled,
       updated_at = excluded.updated_at`
  ).run(
    `tpl-${tpl.template_key.toLowerCase()}`,
    tpl.template_key,
    tpl.subject,
    tpl.body,
    tpl.enabled,
    nowTs
  );
  return d
    .prepare("SELECT * FROM email_templates WHERE template_key = ?")
    .get(tpl.template_key) as unknown as EmailTemplateRecord;
}

export function getEmailLogs(limit = 100): EmailLogRecord[] {
  const d = getDb();
  return d
    .prepare("SELECT * FROM email_logs ORDER BY created_at DESC LIMIT ?")
    .all(limit) as unknown as EmailLogRecord[];
}

export function insertEmailLog(log: EmailLogRecord): EmailLogRecord {
  const d = getDb();
  d.prepare(
    `INSERT INTO email_logs (
      id, merchant_id, recipient_email, template_key, subject, body,
      delivery_mode, status, error_text, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    log.id,
    log.merchant_id,
    log.recipient_email,
    log.template_key,
    log.subject,
    log.body,
    log.delivery_mode,
    log.status,
    log.error_text,
    log.created_at
  );
  return log;
}

export function getDefaultEmailPlatformSettings(): EmailPlatformSettings {
  return {
    provider: "LOCAL_OUTBOX",
    from_email: "billing@podfinch.com",
    from_name: "PodFinch Platform Operations",
    resend_api_key: process.env.RESEND_API_KEY?.trim() || "",
    webhook_url: "",
    auto_suspend_grace_days: 5,
    low_credit_threshold: 25,
    auto_email_enabled: true,
  };
}

export function getEmailPlatformSettings(): EmailPlatformSettings {
  const defaults = getDefaultEmailPlatformSettings();
  const d = getDb();
  const row = d
    .prepare("SELECT value FROM settings WHERE key = 'email_platform_settings'")
    .get() as { value: string } | undefined;
  if (!row) return defaults;
  try {
    const parsed = {
      ...defaults,
      ...(JSON.parse(row.value) as Partial<EmailPlatformSettings>),
    };
    parsed.resend_api_key = decryptSecret(parsed.resend_api_key);
    return parsed;
  } catch {
    return defaults;
  }
}

export function maskEmailPlatformSettings(
  cfg: EmailPlatformSettings
): MaskedEmailPlatformSettings {
  return {
    ...cfg,
    resend_api_key: maskSecretValue(cfg.resend_api_key),
    resendConfigured: Boolean(cfg.resend_api_key?.trim()),
  };
}

export function saveEmailPlatformSettings(
  incoming: Partial<EmailPlatformSettings>
): EmailPlatformSettings {
  const existing = getEmailPlatformSettings();
  const next: EmailPlatformSettings = {
    provider:
      incoming.provider === "RESEND" || incoming.provider === "WEBHOOK"
        ? incoming.provider
        : incoming.provider === "LOCAL_OUTBOX"
          ? "LOCAL_OUTBOX"
          : existing.provider,
    from_email: incoming.from_email?.trim() || existing.from_email,
    from_name: incoming.from_name?.trim() || existing.from_name,
    resend_api_key: existing.resend_api_key,
    webhook_url:
      incoming.webhook_url !== undefined
        ? incoming.webhook_url.trim()
        : existing.webhook_url,
    auto_suspend_grace_days:
      typeof incoming.auto_suspend_grace_days === "number" &&
      Number.isFinite(incoming.auto_suspend_grace_days)
        ? Math.max(1, Math.min(60, Math.round(incoming.auto_suspend_grace_days)))
        : existing.auto_suspend_grace_days,
    low_credit_threshold:
      typeof incoming.low_credit_threshold === "number" &&
      Number.isFinite(incoming.low_credit_threshold)
        ? Math.max(0, Math.min(10000, Math.round(incoming.low_credit_threshold)))
        : existing.low_credit_threshold,
    auto_email_enabled:
      typeof incoming.auto_email_enabled === "boolean"
        ? incoming.auto_email_enabled
        : existing.auto_email_enabled,
  };

  if (typeof incoming.resend_api_key === "string") {
    if (!incoming.resend_api_key.startsWith("••••")) {
      next.resend_api_key = incoming.resend_api_key.trim();
    }
  }

  const toStore = {
    ...next,
    resend_api_key: encryptSecret(next.resend_api_key),
  };
  const d = getDb();
  d.prepare(
    "INSERT INTO settings (key, value) VALUES ('email_platform_settings', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(JSON.stringify(toStore));
  return next;
}
