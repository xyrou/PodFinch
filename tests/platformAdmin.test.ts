import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { MerchantAccountRecord, OrderRecord } from "../src/lib/db";
import {
  buildStoreSalesBreakdown,
  evaluateMerchantOverdueState,
  isSafeExternalWebhookUrl,
  renderTemplate,
} from "../src/lib/platformAdmin";

function makeMerchant(
  overrides: Partial<MerchantAccountRecord>
): MerchantAccountRecord {
  const now = 1_796_000_000;
  return {
    id: "m-1",
    shop_name: "DemoStore",
    owner_name: "Owner",
    owner_email: "owner@example.com",
    tier: "GOLD",
    monthly_fee_usd: 79,
    billing_status: "PAID",
    account_status: "ACTIVE",
    next_due_at: now + 10 * 86400,
    overdue_since: null,
    grace_days: 5,
    auto_suspend_enabled: 1,
    ai_credits_balance: 100,
    ai_credits_used: 0,
    last_reminder_day: 0,
    notes: "",
    suspended_at: null,
    closed_at: null,
    created_at: now - 30 * 86400,
    ...overrides,
  };
}

describe("SaaS Platform Admin billing, SSRF & store sales logic", () => {
  it("evaluates overdue grace days and auto-suspends strictly at >= grace_days", () => {
    const now = 1_796_000_000;

    const paid = makeMerchant({ billing_status: "PAID" });
    assert.equal(evaluateMerchantOverdueState(paid, now).action, "NO_ACTION");

    const day1 = makeMerchant({
      billing_status: "OVERDUE",
      account_status: "GRACE_PERIOD",
      overdue_since: now - 1 * 86400 - 10,
      last_reminder_day: 0,
    });
    assert.equal(evaluateMerchantOverdueState(day1, now).action, "REMINDER_DAY1");

    const day3 = makeMerchant({
      billing_status: "OVERDUE",
      account_status: "GRACE_PERIOD",
      overdue_since: now - 3 * 86400 - 10,
      last_reminder_day: 1,
    });
    assert.equal(evaluateMerchantOverdueState(day3, now).action, "REMINDER_DAY3");

    const day4 = makeMerchant({
      billing_status: "OVERDUE",
      account_status: "GRACE_PERIOD",
      overdue_since: now - 4 * 86400,
      last_reminder_day: 3,
    });
    assert.equal(evaluateMerchantOverdueState(day4, now).action, "NO_ACTION");

    const day5 = makeMerchant({
      billing_status: "OVERDUE",
      account_status: "GRACE_PERIOD",
      overdue_since: now - 5 * 86400,
      last_reminder_day: 3,
    });
    assert.equal(evaluateMerchantOverdueState(day5, now).action, "AUTO_SUSPEND");

    const disabledAuto = makeMerchant({
      billing_status: "OVERDUE",
      account_status: "GRACE_PERIOD",
      overdue_since: now - 8 * 86400,
      auto_suspend_enabled: 0,
      last_reminder_day: 3,
    });
    assert.equal(
      evaluateMerchantOverdueState(disabledAuto, now).action,
      "NO_ACTION"
    );

    const closed = makeMerchant({
      billing_status: "OVERDUE",
      account_status: "CLOSED",
      overdue_since: now - 8 * 86400,
    });
    assert.equal(evaluateMerchantOverdueState(closed, now).action, "NO_ACTION");
  });

  it("blocks localhost, metadata, and RFC1918 SSRF URLs in webhook validation", () => {
    assert.equal(isSafeExternalWebhookUrl("http://127.0.0.1:8080/hook"), false);
    assert.equal(isSafeExternalWebhookUrl("https://localhost/hook"), false);
    assert.equal(
      isSafeExternalWebhookUrl("https://169.254.169.254/latest/meta-data"),
      false
    );
    assert.equal(isSafeExternalWebhookUrl("https://10.0.0.1/internal"), false);
    assert.equal(isSafeExternalWebhookUrl("https://192.168.1.50/hook"), false);
    assert.equal(isSafeExternalWebhookUrl("https://hooks.example.com/mail"), true);
  });

  it("aggregates multi-item sales revenue and quantities per merchant store", () => {
    const stores = [
      makeMerchant({ id: "m-a", shop_name: "AlpWallStudio" }),
      makeMerchant({ id: "m-b", shop_name: "EmptyStore" }),
    ];
    const mockOrders: OrderRecord[] = [
      {
        id: "ORD-1",
        order_number: "1001",
        source_channel: "STOREFRONT_STRIPE",
        shop_name: "AlpWallStudio",
        buyer_name: "B",
        buyer_email: "b@x.com",
        shipping_name: "B",
        shipping_street1: "1",
        shipping_city: "C",
        shipping_state: "TX",
        shipping_zip: "77096",
        shipping_country: "US",
        product_id: "p1",
        product_type: "WALL_MURAL",
        item_title: "Baroque Mural",
        material: "textured_peel_stick",
        is_sample: 0,
        customer_w_in: 92,
        customer_h_in: 64,
        prod_w_in: 92,
        prod_h_in: 64,
        rolls_count: 4,
        quantity: 3,
        crop_x: 0.5,
        crop_y: 0.5,
        personalization_text: "",
        saturation_boost: 15,
        total_usd: 300,
        payment_status: "PAID",
        payment_method: "Stripe",
        stripe_session_id: null,
        stage: "NEW",
        print_file: null,
        raster_file: null,
        preview_file: null,
        receipt_file: null,
        label_file: null,
        tracking_number: null,
        carrier: null,
        goshippo_transaction_id: null,
        qc_summary_json: null,
        operator_notes: "",
        tracking_pushed_at: null,
        tracking_push_status: "",
        wood_revision: "Rev01",
        wood_proof_status: "NOT_REQUIRED",
        ship_by_date: "Nov 28, 2026",
        order_date: "Nov 20, 2026",
        created_at: 1000,
        items: [
          {
            id: "i1",
            order_id: "ORD-1",
            item_index: 1,
            ordered_sku: "pf_nonwoven_92x64",
            external_listing_id: "",
            variant_sku: "pf_nonwoven_92x64",
            product_id: "p1",
            sku_match_status: "EXACT",
            product_type: "WALL_MURAL",
            item_title: "Baroque Mural",
            variation_text: "",
            material: "traditional_nonwoven",
            is_sample: 0,
            customer_w_in: 92,
            customer_h_in: 64,
            prod_w_in: 92,
            prod_h_in: 64,
            rolls_count: 4,
            quantity: 2,
            personalization_text: "",
            unit_price_usd: 110,
            unit_cost: 59,
            cost_currency: "USD",
            facility: "HOUSTON_US",
            print_file: null,
            raster_file: null,
            preview_file: null,
            qc_summary_json: null,
            stage: "NEW",
            created_at: 1000,
          },
          {
            id: "i2",
            order_id: "ORD-1",
            item_index: 2,
            ordered_sku: "pf_wwd18x11",
            external_listing_id: "",
            variant_sku: "pf_wwd18x11",
            product_id: "p2",
            sku_match_status: "EXACT",
            product_type: "WOOD_SIGN",
            item_title: "Racing Wood Sign",
            variation_text: "",
            material: "mdf_6mm",
            is_sample: 0,
            customer_w_in: 18,
            customer_h_in: 11.3,
            prod_w_in: 18,
            prod_h_in: 11.3,
            rolls_count: 1,
            quantity: 1,
            personalization_text: "MARLEY",
            unit_price_usd: 80,
            unit_cost: 950,
            cost_currency: "TRY",
            facility: "TURKEY_MDF",
            print_file: null,
            raster_file: null,
            preview_file: null,
            qc_summary_json: null,
            stage: "NEW",
            created_at: 1000,
          },
        ],
      },
    ];

    const summary = buildStoreSalesBreakdown(stores, mockOrders);
    const alp = summary.find((s) => s.merchantId === "m-a")!;
    assert.equal(alp.totalOrders, 1);
    assert.equal(alp.totalUnitsSold, 3);
    assert.equal(alp.totalOrderRevenueUsd, 300);
    assert.equal(alp.products.length, 2);
    assert.equal(alp.products[0].revenueUsd, 220);
  });

  it("renders email template placeholders accurately", () => {
    const out = renderTemplate("Store {{shop_name}} owes ${{monthly_fee_usd}}", {
      shop_name: "NordicTimberSigns",
      monthly_fee_usd: "49.00",
    });
    assert.equal(out, "Store NordicTimberSigns owes $49.00");
  });
});
