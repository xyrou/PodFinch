import { NextResponse } from "next/server";
import {
  createMerchantAccount,
  deleteMerchantAccountCascade,
  getMerchantAccounts,
  getMerchantById,
  insertMerchantPayment,
  updateMerchantAccount,
} from "@/lib/db";
import type { MerchantTier } from "@/lib/pricing";
import {
  runOverdueBillingSweep,
  sendPlatformEmail,
} from "@/lib/platformAdmin";
import {
  enforceApiSecurity,
  safeErrorMessage,
  sanitizeIdentifier,
} from "@/lib/security";

const ALLOWED_TIERS: MerchantTier[] = ["BRONZE", "SILVER", "GOLD", "PLATINUM"];
const ALLOWED_PAY_TYPES = [
  "SUBSCRIPTION",
  "ORDER_FULFILLMENT",
  "AI_CREDITS",
  "ADJUSTMENT",
] as const;

export async function POST(req: Request) {
  const denied = enforceApiSecurity(req);
  if (denied) return denied;

  try {
    const body = (await req.json()) as {
      action:
        | "create_merchant"
        | "update_merchant"
        | "record_payment"
        | "mark_unpaid"
        | "suspend_account"
        | "reactivate_account"
        | "close_account"
        | "delete_account"
        | "run_overdue_sweep";
      merchantId?: string;
      shop_name?: string;
      owner_name?: string;
      owner_email?: string;
      tier?: MerchantTier;
      monthly_fee_usd?: number;
      grace_days?: number;
      auto_suspend_enabled?: boolean;
      ai_credits_balance?: number;
      notes?: string;
      amount_usd?: number;
      payment_date?: string;
      payment_type?: (typeof ALLOWED_PAY_TYPES)[number];
      payment_method?: string;
      reference?: string;
      overdueDays?: number;
      confirmShopName?: string;
    };

    if (body.action === "run_overdue_sweep") {
      const sweep = await runOverdueBillingSweep();
      return NextResponse.json({ ok: true, sweep });
    }

    if (body.action === "create_merchant") {
      const shopName = (body.shop_name ?? "").trim();
      const ownerName = (body.owner_name ?? "").trim();
      const ownerEmail = (body.owner_email ?? "").trim();
      if (!shopName || !ownerName || !ownerEmail.includes("@")) {
        return NextResponse.json(
          {
            ok: false,
            error: "Valid shop_name, owner_name, and owner_email are required.",
          },
          { status: 400 }
        );
      }

      const fee = Number(body.monthly_fee_usd ?? 29);
      const grace = Number(body.grace_days ?? 5);
      const credits = Number(body.ai_credits_balance ?? 100);
      if (
        !Number.isFinite(fee) ||
        fee < 0 ||
        fee > 50000 ||
        !Number.isInteger(grace) ||
        grace < 1 ||
        grace > 60 ||
        !Number.isFinite(credits) ||
        credits < 0 ||
        credits > 1000000
      ) {
        return NextResponse.json(
          {
            ok: false,
            error:
              "Invalid monthly_fee_usd (>= 0), grace_days (1..60), or ai_credits_balance.",
          },
          { status: 400 }
        );
      }

      const tier: MerchantTier = ALLOWED_TIERS.includes(body.tier as MerchantTier)
        ? (body.tier as MerchantTier)
        : "BRONZE";
      const nowTs = Math.floor(Date.now() / 1000);
      const overdueDays =
        typeof body.overdueDays === "number" && Number.isFinite(body.overdueDays)
          ? Math.max(0, Math.floor(body.overdueDays))
          : 0;

      const isOverdue = overdueDays > 0;
      const overdueSince = isOverdue ? nowTs - overdueDays * 86400 : null;
      const nextDueAt = isOverdue ? overdueSince! : nowTs + 30 * 86400;

      const id = `merch-${sanitizeIdentifier(shopName.toLowerCase(), 24)}-${String(nowTs).slice(-4)}`;
      const existingDup = getMerchantAccounts().find(
        (m) => m.shop_name.toLowerCase() === shopName.toLowerCase()
      );
      if (existingDup) {
        return NextResponse.json(
          { ok: false, error: `Store '${shopName}' already exists.` },
          { status: 409 }
        );
      }

      const created = createMerchantAccount({
        id,
        shop_name: shopName,
        owner_name: ownerName,
        owner_email: ownerEmail,
        tier,
        monthly_fee_usd: Number(fee.toFixed(2)),
        billing_status: isOverdue ? "OVERDUE" : "PAID",
        account_status: isOverdue ? "GRACE_PERIOD" : "ACTIVE",
        next_due_at: nextDueAt,
        overdue_since: overdueSince,
        grace_days: grace,
        auto_suspend_enabled: body.auto_suspend_enabled === false ? 0 : 1,
        ai_credits_balance: Math.round(credits),
        ai_credits_used: 0,
        last_reminder_day: 0,
        notes: (body.notes ?? "").trim(),
        suspended_at: null,
        closed_at: null,
        created_at: nowTs,
      });

      return NextResponse.json({ ok: true, merchant: created });
    }

    if (!body.merchantId) {
      return NextResponse.json(
        { ok: false, error: "merchantId is required." },
        { status: 400 }
      );
    }

    const merch = getMerchantById(body.merchantId);
    if (!merch) {
      return NextResponse.json(
        { ok: false, error: `Merchant not found: ${body.merchantId}` },
        { status: 404 }
      );
    }

    const nowTs = Math.floor(Date.now() / 1000);

    if (body.action === "update_merchant") {
      const fee =
        body.monthly_fee_usd !== undefined
          ? Number(body.monthly_fee_usd)
          : merch.monthly_fee_usd;
      const grace =
        body.grace_days !== undefined ? Number(body.grace_days) : merch.grace_days;
      if (
        !Number.isFinite(fee) ||
        fee < 0 ||
        fee > 50000 ||
        !Number.isInteger(grace) ||
        grace < 1 ||
        grace > 60
      ) {
        return NextResponse.json(
          { ok: false, error: "Invalid fee or grace_days (1..60)." },
          { status: 400 }
        );
      }

      const updated = updateMerchantAccount(merch.id, {
        owner_name: body.owner_name?.trim() || merch.owner_name,
        owner_email:
          body.owner_email && body.owner_email.includes("@")
            ? body.owner_email.trim()
            : merch.owner_email,
        tier: ALLOWED_TIERS.includes(body.tier as MerchantTier)
          ? (body.tier as MerchantTier)
          : merch.tier,
        monthly_fee_usd: Number(fee.toFixed(2)),
        grace_days: grace,
        auto_suspend_enabled:
          body.auto_suspend_enabled !== undefined
            ? body.auto_suspend_enabled
              ? 1
              : 0
            : merch.auto_suspend_enabled,
        notes: body.notes !== undefined ? body.notes.trim() : merch.notes,
      });
      return NextResponse.json({ ok: true, merchant: updated });
    }

    if (body.action === "record_payment") {
      const amountUsd = Number(body.amount_usd ?? merch.monthly_fee_usd);
      if (!Number.isFinite(amountUsd) || amountUsd <= 0 || amountUsd > 500000) {
        return NextResponse.json(
          { ok: false, error: "Payment amount_usd must be a finite number > 0." },
          { status: 400 }
        );
      }
      const payDate =
        body.payment_date && /^\d{4}-\d{2}-\d{2}$/.test(body.payment_date)
          ? body.payment_date
          : new Date().toISOString().slice(0, 10);
      const payType = ALLOWED_PAY_TYPES.includes(
        body.payment_type as (typeof ALLOWED_PAY_TYPES)[number]
      )
        ? (body.payment_type as (typeof ALLOWED_PAY_TYPES)[number])
        : "SUBSCRIPTION";
      const ref =
        body.reference?.trim() || `INV-${String(nowTs).slice(-6)}`;

      const payment = insertMerchantPayment({
        id: `pay-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
        merchant_id: merch.id,
        payment_date: payDate,
        amount_usd: Number(amountUsd.toFixed(2)),
        payment_type: payType,
        payment_method:
          body.payment_method?.trim() || "Stripe Card •••• 4242",
        status: "PAID",
        reference: ref,
        created_at: nowTs,
      });

      const updated = updateMerchantAccount(merch.id, {
        billing_status: "PAID",
        account_status:
          merch.account_status === "CLOSED" ? "CLOSED" : "ACTIVE",
        next_due_at: nowTs + 30 * 86400,
        overdue_since: null,
        suspended_at: null,
        last_reminder_day: 0,
      });

      await sendPlatformEmail({
        merchantId: merch.id,
        to: merch.owner_email,
        templateKey: "PAYMENT_CONFIRMED",
        variables: {
          shop_name: merch.shop_name,
          owner_name: merch.owner_name,
          amount_usd: Number(amountUsd).toFixed(2),
          reference: ref,
        },
      });

      return NextResponse.json({ ok: true, payment, merchant: updated });
    }

    if (body.action === "mark_unpaid") {
      const days = Number(body.overdueDays ?? 1);
      if (!Number.isFinite(days) || days < 1 || days > 90) {
        return NextResponse.json(
          { ok: false, error: "overdueDays must be between 1 and 90." },
          { status: 400 }
        );
      }
      const overdueSince = nowTs - Math.floor(days) * 86400;
      const updated = updateMerchantAccount(merch.id, {
        billing_status: "OVERDUE",
        account_status: "GRACE_PERIOD",
        overdue_since: overdueSince,
        next_due_at: overdueSince,
        suspended_at: null,
        last_reminder_day: 0,
      });
      return NextResponse.json({ ok: true, merchant: updated });
    }

    if (body.action === "suspend_account") {
      const updated = updateMerchantAccount(merch.id, {
        billing_status: "SUSPENDED",
        account_status: "SUSPENDED",
        suspended_at: nowTs,
      });
      await sendPlatformEmail({
        merchantId: merch.id,
        to: merch.owner_email,
        templateKey: "ACCOUNT_SUSPENDED_DAY5",
        variables: {
          shop_name: merch.shop_name,
          owner_name: merch.owner_name,
          monthly_fee_usd: merch.monthly_fee_usd.toFixed(2),
          days_overdue: merch.grace_days || 5,
          grace_days: merch.grace_days || 5,
        },
      });
      return NextResponse.json({ ok: true, merchant: updated });
    }

    if (body.action === "reactivate_account") {
      const updated = updateMerchantAccount(merch.id, {
        billing_status: "PAID",
        account_status: "ACTIVE",
        next_due_at: nowTs + 30 * 86400,
        overdue_since: null,
        suspended_at: null,
        closed_at: null,
        last_reminder_day: 0,
      });
      return NextResponse.json({ ok: true, merchant: updated });
    }

    if (body.action === "close_account") {
      const updated = updateMerchantAccount(merch.id, {
        billing_status: "CLOSED",
        account_status: "CLOSED",
        closed_at: nowTs,
      });
      await sendPlatformEmail({
        merchantId: merch.id,
        to: merch.owner_email,
        templateKey: "ACCOUNT_CLOSED",
        variables: {
          shop_name: merch.shop_name,
          owner_name: merch.owner_name,
        },
      });
      return NextResponse.json({ ok: true, merchant: updated });
    }

    if (body.action === "delete_account") {
      if ((body.confirmShopName ?? "").trim() !== merch.shop_name) {
        return NextResponse.json(
          {
            ok: false,
            error: `Confirmation mismatch: type "${merch.shop_name}" exactly to permanently delete this account.`,
          },
          { status: 400 }
        );
      }
      deleteMerchantAccountCascade(merch.id);
      return NextResponse.json({ ok: true, deletedId: merch.id });
    }

    return NextResponse.json(
      { ok: false, error: `Unsupported action: ${String(body.action)}` },
      { status: 400 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: safeErrorMessage(err, "Merchant admin action failed."),
      },
      { status: 500 }
    );
  }
}
