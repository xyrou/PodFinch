import { NextResponse } from "next/server";
import {
  getAiCreditLedger,
  getAiToolPricing,
  getCatalogVariants,
  getEmailLogs,
  getEmailPlatformSettings,
  getEmailTemplates,
  getMerchantAccounts,
  getMerchantPayments,
  getOrders,
  getProducts,
  maskEmailPlatformSettings,
} from "@/lib/db";
import {
  buildStoreSalesBreakdown,
  evaluateMerchantOverdueState,
} from "@/lib/platformAdmin";
import { enforceApiSecurity } from "@/lib/security";

export async function GET(req: Request) {
  const denied = enforceApiSecurity(req, {
    requireSameOrigin: false,
    requireAdmin: true,
  });
  if (denied) return denied;

  const merchants = getMerchantAccounts();
  const payments = getMerchantPayments();
  const orders = getOrders();
  const products = getProducts();
  const variants = getCatalogVariants();
  const aiTools = getAiToolPricing();
  const creditLedger = getAiCreditLedger(100);
  const emailTemplates = getEmailTemplates();
  const emailLogs = getEmailLogs(100);
  const emailSettings = maskEmailPlatformSettings(getEmailPlatformSettings());
  const salesBreakdown = buildStoreSalesBreakdown(merchants, orders);

  const nowSec = Math.floor(Date.now() / 1000);
  const salesByMerchantId = new Map(
    salesBreakdown.map((s) => [s.merchantId, s])
  );
  const paymentsByMerchantId = new Map<string, typeof payments>();
  for (const p of payments) {
    const arr = paymentsByMerchantId.get(p.merchant_id);
    if (arr) arr.push(p);
    else paymentsByMerchantId.set(p.merchant_id, [p]);
  }

  const hydratedMerchants = merchants.map((m) => {
    const mPayments = paymentsByMerchantId.get(m.id) ?? [];
    const totalPaidUsd = Number(
      mPayments
        .filter((p) => p.status === "PAID")
        .reduce((sum, p) => sum + Number(p.amount_usd || 0), 0)
        .toFixed(2)
    );
    const { daysOverdue, action } = evaluateMerchantOverdueState(m, nowSec);
    const dueDaysExact =
      m.overdue_since && m.billing_status !== "PAID"
        ? Math.max(0, Math.floor((nowSec - m.overdue_since) / 86400))
        : daysOverdue;

    return {
      ...m,
      payments: mPayments,
      totalPaidUsd,
      daysOverdue: dueDaysExact,
      pendingSweepAction: action,
      salesSummary: salesByMerchantId.get(m.id) ?? {
        merchantId: m.id,
        shopName: m.shop_name,
        totalOrders: 0,
        totalUnitsSold: 0,
        totalOrderRevenueUsd: 0,
        products: [],
      },
    };
  });

  const activeCount = merchants.filter((m) => m.account_status === "ACTIVE").length;
  const graceCount = merchants.filter(
    (m) => m.account_status === "GRACE_PERIOD"
  ).length;
  const suspendedCount = merchants.filter(
    (m) => m.account_status === "SUSPENDED"
  ).length;
  const closedCount = merchants.filter((m) => m.account_status === "CLOSED").length;
  const mrrUsd = Number(
    merchants
      .filter(
        (m) =>
          m.account_status === "ACTIVE" || m.account_status === "GRACE_PERIOD"
      )
      .reduce((acc, m) => acc + Number(m.monthly_fee_usd || 0), 0)
      .toFixed(2)
  );
  const totalCollectedUsd = Number(
    payments
      .filter((p) => p.status === "PAID")
      .reduce((acc, p) => acc + Number(p.amount_usd || 0), 0)
      .toFixed(2)
  );
  const totalAiCreditsUsed = merchants.reduce(
    (acc, m) => acc + Number(m.ai_credits_used || 0),
    0
  );

  return NextResponse.json({
    ok: true,
    kpis: {
      totalStores: merchants.length,
      activeCount,
      graceCount,
      suspendedCount,
      closedCount,
      mrrUsd,
      totalCollectedUsd,
      totalAiCreditsUsed,
    },
    merchants: hydratedMerchants,
    salesBreakdown,
    aiTools,
    creditLedger,
    emailTemplates,
    emailLogs,
    emailSettings,
    products,
    variantCount: variants.length,
  });
}
