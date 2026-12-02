import { NextResponse } from "next/server";
import {
  getAiToolPricing,
  getEmailPlatformSettings,
  getMerchantById,
  insertAiCreditLedger,
  insertMerchantPayment,
  updateMerchantAccount,
  upsertAiToolPricing,
} from "@/lib/db";
import { sendPlatformEmail } from "@/lib/platformAdmin";
import { enforceApiSecurity, safeErrorMessage } from "@/lib/security";

export async function POST(req: Request) {
  const denied = enforceApiSecurity(req);
  if (denied) return denied;

  try {
    const body = (await req.json()) as {
      action:
        | "update_tool_pricing"
        | "adjust_credits"
        | "simulate_tool_usage";
      tool_key?: string;
      name?: string;
      description?: string;
      credits_per_run?: number;
      usd_per_credit?: number;
      enabled?: boolean;
      merchantId?: string;
      creditsDelta?: number;
      recordPayment?: boolean;
      note?: string;
    };

    if (body.action === "update_tool_pricing") {
      const toolKey = (body.tool_key ?? "").trim();
      const creditsPerRun = Number(body.credits_per_run);
      const usdPerCredit = Number(body.usd_per_credit);
      if (
        !toolKey ||
        !Number.isInteger(creditsPerRun) ||
        creditsPerRun < 1 ||
        creditsPerRun > 1000 ||
        !Number.isFinite(usdPerCredit) ||
        usdPerCredit < 0 ||
        usdPerCredit > 100
      ) {
        return NextResponse.json(
          {
            ok: false,
            error:
              "tool_key, integer credits_per_run (1..1000), and usd_per_credit (>= 0) are required.",
          },
          { status: 400 }
        );
      }

      const saved = upsertAiToolPricing({
        tool_key: toolKey,
        name: body.name?.trim(),
        description: body.description?.trim(),
        credits_per_run: creditsPerRun,
        usd_per_credit: Number(usdPerCredit.toFixed(4)),
        enabled: body.enabled === false ? 0 : 1,
      });

      return NextResponse.json({ ok: true, tool: saved });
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

    if (body.action === "adjust_credits") {
      const delta = Number(body.creditsDelta);
      if (
        !Number.isInteger(delta) ||
        delta === 0 ||
        Math.abs(delta) > 100000
      ) {
        return NextResponse.json(
          { ok: false, error: "creditsDelta must be a non-zero integer." },
          { status: 400 }
        );
      }

      const nextBalance = merch.ai_credits_balance + delta;
      if (nextBalance < 0) {
        return NextResponse.json(
          { ok: false, error: "Credit balance cannot drop below 0." },
          { status: 400 }
        );
      }

      const amountUsd = Number((Math.abs(delta) * 0.1).toFixed(2));
      const updated = updateMerchantAccount(merch.id, {
        ai_credits_balance: nextBalance,
      });
      insertAiCreditLedger({
        id: `acl-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
        merchant_id: merch.id,
        tool_key: delta > 0 ? "topup" : "manual_adjustment",
        credits_delta: delta,
        amount_usd: delta > 0 ? amountUsd : 0,
        note:
          body.note?.trim() ||
          (delta > 0 ? "Admin AI credit wallet top-up" : "Manual credit deduction"),
        created_at: nowTs,
      });

      if (delta > 0 && body.recordPayment) {
        insertMerchantPayment({
          id: `pay-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
          merchant_id: merch.id,
          payment_date: new Date().toISOString().slice(0, 10),
          amount_usd: amountUsd,
          payment_type: "AI_CREDITS",
          payment_method: "Admin Top-Up Invoice",
          status: "PAID",
          reference: `CRD-${String(nowTs).slice(-6)}`,
          created_at: nowTs,
        });
      }

      return NextResponse.json({ ok: true, merchant: updated });
    }

    if (body.action === "simulate_tool_usage") {
      if (
        merch.account_status === "SUSPENDED" ||
        merch.account_status === "CLOSED"
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: `Account ${merch.shop_name} is ${merch.account_status} — AI tools are blocked until reactivated.`,
          },
          { status: 403 }
        );
      }

      const tool = getAiToolPricing().find(
        (t) => t.tool_key === (body.tool_key ?? "").trim()
      );
      if (!tool || tool.enabled !== 1) {
        return NextResponse.json(
          { ok: false, error: "Selected AI tool is unavailable or disabled." },
          { status: 400 }
        );
      }

      if (merch.ai_credits_balance < tool.credits_per_run) {
        return NextResponse.json(
          {
            ok: false,
            error: `Insufficient AI credits (${merch.ai_credits_balance} available, ${tool.credits_per_run} required).`,
          },
          { status: 402 }
        );
      }

      const nextBalance = merch.ai_credits_balance - tool.credits_per_run;
      const nextUsed = merch.ai_credits_used + tool.credits_per_run;
      const runUsd = Number(
        (tool.credits_per_run * tool.usd_per_credit).toFixed(2)
      );

      const updated = updateMerchantAccount(merch.id, {
        ai_credits_balance: nextBalance,
        ai_credits_used: nextUsed,
      });

      insertAiCreditLedger({
        id: `acl-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
        merchant_id: merch.id,
        tool_key: tool.tool_key,
        credits_delta: -tool.credits_per_run,
        amount_usd: runUsd,
        note: `Executed ${tool.name}`,
        created_at: nowTs,
      });

      const emailSettings = getEmailPlatformSettings();
      if (
        emailSettings.auto_email_enabled &&
        nextBalance <= emailSettings.low_credit_threshold
      ) {
        await sendPlatformEmail({
          merchantId: merch.id,
          to: merch.owner_email,
          templateKey: "LOW_AI_CREDITS",
          variables: {
            shop_name: merch.shop_name,
            owner_name: merch.owner_name,
            ai_credits_balance: nextBalance,
          },
        });
      }

      return NextResponse.json({
        ok: true,
        merchant: updated,
        creditsCharged: tool.credits_per_run,
        usdCharged: runUsd,
      });
    }

    return NextResponse.json(
      { ok: false, error: `Unsupported action: ${String(body.action)}` },
      { status: 400 }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "AI credits operation failed.") },
      { status: 500 }
    );
  }
}
