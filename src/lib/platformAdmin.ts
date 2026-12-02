import {
  getEmailPlatformSettings,
  getEmailTemplates,
  getMerchantAccounts,
  insertEmailLog,
  updateMerchantAccount,
  type EmailLogRecord,
  type MerchantAccountRecord,
  type OrderRecord,
} from "./db";

/**
 * Prevents SSRF against localhost, metadata endpoints, and private RFC1918 networks.
 */
export function isSafeExternalWebhookUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl ?? "").trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === "localhost" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      return false;
    }
    const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4) {
      const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
      if (
        a === 127 ||
        a === 10 ||
        a === 0 ||
        (a === 169 && b === 254) ||
        (a === 192 && b === 168) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 100 && b >= 64 && b <= 127)
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export type OverdueAction =
  | "AUTO_SUSPEND"
  | "REMINDER_DAY3"
  | "REMINDER_DAY1"
  | "NO_ACTION";

export function evaluateMerchantOverdueState(
  merchant: MerchantAccountRecord,
  nowSec = Math.floor(Date.now() / 1000)
): { daysOverdue: number; action: OverdueAction } {
  if (
    merchant.account_status === "CLOSED" ||
    merchant.account_status === "SUSPENDED" ||
    merchant.billing_status === "PAID" ||
    merchant.billing_status === "CLOSED"
  ) {
    return { daysOverdue: 0, action: "NO_ACTION" };
  }

  const dueRef = merchant.overdue_since ?? merchant.next_due_at;
  if (!dueRef || nowSec <= dueRef) {
    return { daysOverdue: 0, action: "NO_ACTION" };
  }

  const daysOverdue = Math.max(0, Math.floor((nowSec - dueRef) / 86400));
  const graceDays = Math.max(1, merchant.grace_days || 5);

  if (merchant.auto_suspend_enabled === 1 && daysOverdue >= graceDays) {
    return { daysOverdue, action: "AUTO_SUSPEND" };
  }
  if (daysOverdue >= 3 && merchant.last_reminder_day < 3) {
    return { daysOverdue, action: "REMINDER_DAY3" };
  }
  if (daysOverdue >= 1 && merchant.last_reminder_day < 1) {
    return { daysOverdue, action: "REMINDER_DAY1" };
  }
  return { daysOverdue, action: "NO_ACTION" };
}

export function renderTemplate(
  templateText: string,
  vars: Record<string, string | number>
): string {
  return (templateText || "").replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const val = vars[key];
    return val !== undefined && val !== null ? String(val) : "";
  });
}

export async function sendPlatformEmail(params: {
  merchantId: string | null;
  to: string;
  templateKey: string;
  variables?: Record<string, string | number>;
  customSubject?: string;
  customBody?: string;
}): Promise<EmailLogRecord> {
  const settings = getEmailPlatformSettings();
  const templates = getEmailTemplates();
  const tpl = templates.find((t) => t.template_key === params.templateKey);
  const vars = params.variables ?? {};

  const subject = params.customSubject
    ? renderTemplate(params.customSubject, vars)
    : renderTemplate(tpl?.subject || `PodFinch Notice (${params.templateKey})`, vars);
  const body = params.customBody
    ? renderTemplate(params.customBody, vars)
    : renderTemplate(tpl?.body || "", vars);

  const nowTs = Math.floor(Date.now() / 1000);
  const logId = `eml-${nowTs}-${Math.random().toString(36).slice(2, 7)}`;

  let deliveryMode = settings.provider;
  let status: "LOGGED" | "SENT" | "FAILED" = "LOGGED";
  let errorText: string | null = null;

  if (settings.provider === "RESEND" && settings.resend_api_key?.trim()) {
    try {
      const resp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${settings.resend_api_key.trim()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: `${settings.from_name} <${settings.from_email}>`,
          to: [params.to],
          subject,
          text: body,
        }),
      });
      if (resp.ok) {
        status = "SENT";
      } else {
        status = "FAILED";
        errorText = `Resend HTTP ${resp.status}`;
      }
    } catch (err) {
      status = "FAILED";
      errorText = err instanceof Error ? err.message.slice(0, 180) : "Resend error";
    }
  } else if (
    settings.provider === "WEBHOOK" &&
    isSafeExternalWebhookUrl(settings.webhook_url)
  ) {
    try {
      const resp = await fetch(settings.webhook_url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          from: settings.from_email,
          fromName: settings.from_name,
          to: params.to,
          templateKey: params.templateKey,
          subject,
          text: body,
        }),
      });
      if (resp.ok) {
        status = "SENT";
      } else {
        status = "FAILED";
        errorText = `Webhook HTTP ${resp.status}`;
      }
    } catch (err) {
      status = "FAILED";
      errorText = err instanceof Error ? err.message.slice(0, 180) : "Webhook error";
    }
  } else {
    deliveryMode = "LOCAL_OUTBOX";
    status = "LOGGED";
  }

  return insertEmailLog({
    id: logId,
    merchant_id: params.merchantId,
    recipient_email: params.to,
    template_key: params.templateKey,
    subject,
    body,
    delivery_mode: deliveryMode,
    status,
    error_text: errorText,
    created_at: nowTs,
  });
}

export async function runOverdueBillingSweep(
  nowSec = Math.floor(Date.now() / 1000)
): Promise<{
  evaluatedCount: number;
  suspendedIds: string[];
  remindedIds: string[];
  emailsQueued: number;
  lowCreditStoreIds: string[];
}> {
  const settings = getEmailPlatformSettings();
  const merchants = getMerchantAccounts();

  const suspendedIds: string[] = [];
  const remindedIds: string[] = [];
  const lowCreditStoreIds: string[] = [];
  let emailsQueued = 0;

  for (const m of merchants) {
    if (
      m.account_status === "ACTIVE" &&
      m.ai_credits_balance <= settings.low_credit_threshold
    ) {
      lowCreditStoreIds.push(m.id);
    }

    const { daysOverdue, action } = evaluateMerchantOverdueState(m, nowSec);
    if (action === "NO_ACTION") continue;

    const vars = {
      shop_name: m.shop_name,
      owner_name: m.owner_name,
      monthly_fee_usd: m.monthly_fee_usd.toFixed(2),
      days_overdue: daysOverdue,
      grace_days: m.grace_days || settings.auto_suspend_grace_days || 5,
      ai_credits_balance: m.ai_credits_balance,
    };

    if (action === "AUTO_SUSPEND") {
      updateMerchantAccount(m.id, {
        account_status: "SUSPENDED",
        billing_status: "SUSPENDED",
        suspended_at: nowSec,
        last_reminder_day: Math.max(m.last_reminder_day, m.grace_days || 5),
      });
      suspendedIds.push(m.id);
      if (settings.auto_email_enabled) {
        await sendPlatformEmail({
          merchantId: m.id,
          to: m.owner_email,
          templateKey: "ACCOUNT_SUSPENDED_DAY5",
          variables: vars,
        });
        emailsQueued++;
      }
    } else if (action === "REMINDER_DAY3") {
      updateMerchantAccount(m.id, {
        account_status: "GRACE_PERIOD",
        billing_status: "OVERDUE",
        last_reminder_day: 3,
      });
      remindedIds.push(m.id);
      if (settings.auto_email_enabled) {
        await sendPlatformEmail({
          merchantId: m.id,
          to: m.owner_email,
          templateKey: "BILLING_REMINDER_DAY3",
          variables: vars,
        });
        emailsQueued++;
      }
    } else if (action === "REMINDER_DAY1") {
      updateMerchantAccount(m.id, {
        account_status: "GRACE_PERIOD",
        billing_status: "OVERDUE",
        last_reminder_day: 1,
      });
      remindedIds.push(m.id);
      if (settings.auto_email_enabled) {
        await sendPlatformEmail({
          merchantId: m.id,
          to: m.owner_email,
          templateKey: "BILLING_REMINDER_DAY1",
          variables: vars,
        });
        emailsQueued++;
      }
    }
  }

  return {
    evaluatedCount: merchants.length,
    suspendedIds,
    remindedIds,
    emailsQueued,
    lowCreditStoreIds,
  };
}

export interface StoreProductSaleRow {
  productId: string;
  itemTitle: string;
  productType: string;
  unitsSold: number;
  ordersCount: number;
  revenueUsd: number;
}

export interface StoreSalesSummary {
  merchantId: string;
  shopName: string;
  totalOrders: number;
  totalUnitsSold: number;
  totalOrderRevenueUsd: number;
  products: StoreProductSaleRow[];
}

export function buildStoreSalesBreakdown(
  merchants: MerchantAccountRecord[],
  orders: OrderRecord[]
): StoreSalesSummary[] {
  const byShopLower = new Map<string, MerchantAccountRecord>();
  for (const m of merchants) {
    byShopLower.set(m.shop_name.trim().toLowerCase(), m);
  }

  const accMap = new Map<
    string,
    {
      merchantId: string;
      shopName: string;
      totalOrders: number;
      totalUnitsSold: number;
      totalOrderRevenueUsd: number;
      prodMap: Map<string, StoreProductSaleRow>;
    }
  >();

  for (const m of merchants) {
    accMap.set(m.id, {
      merchantId: m.id,
      shopName: m.shop_name,
      totalOrders: 0,
      totalUnitsSold: 0,
      totalOrderRevenueUsd: 0,
      prodMap: new Map(),
    });
  }

  for (const ord of orders) {
    const matchedMerch = byShopLower.get((ord.shop_name || "").trim().toLowerCase());
    const key = matchedMerch ? matchedMerch.id : "unassigned";
    let bucket = accMap.get(key);
    if (!bucket) {
      bucket = {
        merchantId: "unassigned",
        shopName: ord.shop_name || "Unassigned Storefront",
        totalOrders: 0,
        totalUnitsSold: 0,
        totalOrderRevenueUsd: 0,
        prodMap: new Map(),
      };
      accMap.set(key, bucket);
    }

    bucket.totalOrders += 1;
    bucket.totalOrderRevenueUsd += Number(ord.total_usd || 0);

    const items = ord.items && ord.items.length > 0 ? ord.items : null;
    if (items) {
      for (const it of items) {
        const qty = Math.max(1, Number(it.quantity || 1));
        const rev = Number(((it.unit_price_usd || 0) * qty).toFixed(2));
        bucket.totalUnitsSold += qty;
        const pKey = it.product_id || it.item_title;
        const cur = bucket.prodMap.get(pKey) ?? {
          productId: it.product_id,
          itemTitle: it.item_title,
          productType: it.product_type,
          unitsSold: 0,
          ordersCount: 0,
          revenueUsd: 0,
        };
        cur.unitsSold += qty;
        cur.ordersCount += 1;
        cur.revenueUsd += rev;
        bucket.prodMap.set(pKey, cur);
      }
    } else {
      const qty = Math.max(1, Number(ord.quantity || 1));
      bucket.totalUnitsSold += qty;
      const pKey = ord.product_id || ord.item_title;
      const cur = bucket.prodMap.get(pKey) ?? {
        productId: ord.product_id,
        itemTitle: ord.item_title,
        productType: ord.product_type,
        unitsSold: 0,
        ordersCount: 0,
        revenueUsd: 0,
      };
      cur.unitsSold += qty;
      cur.ordersCount += 1;
      cur.revenueUsd += Number(ord.total_usd || 0);
      bucket.prodMap.set(pKey, cur);
    }
  }

  return Array.from(accMap.values()).map((b) => ({
    merchantId: b.merchantId,
    shopName: b.shopName,
    totalOrders: b.totalOrders,
    totalUnitsSold: b.totalUnitsSold,
    totalOrderRevenueUsd: Number(b.totalOrderRevenueUsd.toFixed(2)),
    products: Array.from(b.prodMap.values())
      .map((p) => ({ ...p, revenueUsd: Number(p.revenueUsd.toFixed(2)) }))
      .sort((a, bRow) => bRow.revenueUsd - a.revenueUsd),
  }));
}
