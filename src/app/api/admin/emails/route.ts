import { NextResponse } from "next/server";
import {
  getMerchantById,
  maskEmailPlatformSettings,
  saveEmailPlatformSettings,
  upsertEmailTemplate,
  type EmailPlatformSettings,
} from "@/lib/db";
import {
  isSafeExternalWebhookUrl,
  sendPlatformEmail,
} from "@/lib/platformAdmin";
import { enforceApiSecurity, safeErrorMessage } from "@/lib/security";

export async function POST(req: Request) {
  const denied = enforceApiSecurity(req);
  if (denied) return denied;

  try {
    const body = (await req.json()) as {
      action: "save_email_settings" | "save_template" | "send_manual_email";
      settings?: Partial<EmailPlatformSettings>;
      template_key?: string;
      subject?: string;
      body?: string;
      enabled?: boolean;
      merchantId?: string | null;
      to?: string;
    };

    if (body.action === "save_email_settings" && body.settings) {
      const s = body.settings;
      if (s.from_email !== undefined && !s.from_email.includes("@")) {
        return NextResponse.json(
          { ok: false, error: "Valid from_email address is required." },
          { status: 400 }
        );
      }
      if (s.provider === "WEBHOOK" || (s.webhook_url && s.webhook_url.trim())) {
        const urlToCheck = s.webhook_url?.trim() || "";
        if (s.provider === "WEBHOOK" && !isSafeExternalWebhookUrl(urlToCheck)) {
          return NextResponse.json(
            {
              ok: false,
              error:
                "Webhook URL must be a public https:// endpoint (localhost and private IPs blocked).",
            },
            { status: 400 }
          );
        }
        if (urlToCheck && !isSafeExternalWebhookUrl(urlToCheck)) {
          return NextResponse.json(
            {
              ok: false,
              error:
                "Webhook URL must be a public https:// endpoint (localhost and private IPs blocked).",
            },
            { status: 400 }
          );
        }
      }

      const saved = saveEmailPlatformSettings(s);
      return NextResponse.json({
        ok: true,
        emailSettings: maskEmailPlatformSettings(saved),
      });
    }

    if (body.action === "save_template") {
      const key = (body.template_key ?? "").trim();
      const subject = (body.subject ?? "").trim();
      const tplBody = (body.body ?? "").trim();
      if (!key || !subject || !tplBody) {
        return NextResponse.json(
          {
            ok: false,
            error: "template_key, subject, and body are required.",
          },
          { status: 400 }
        );
      }
      const saved = upsertEmailTemplate({
        template_key: key,
        subject,
        body: tplBody,
        enabled: body.enabled === false ? 0 : 1,
      });
      return NextResponse.json({ ok: true, template: saved });
    }

    if (body.action === "send_manual_email") {
      const merch = body.merchantId ? getMerchantById(body.merchantId) : undefined;
      const toEmail = (body.to ?? merch?.owner_email ?? "").trim();
      if (!toEmail || !toEmail.includes("@")) {
        return NextResponse.json(
          { ok: false, error: "Valid recipient email is required." },
          { status: 400 }
        );
      }

      const log = await sendPlatformEmail({
        merchantId: merch?.id ?? null,
        to: toEmail,
        templateKey: body.template_key?.trim() || "MANUAL_NOTICE",
        customSubject: body.subject?.trim(),
        customBody: body.body?.trim(),
        variables: merch
          ? {
              shop_name: merch.shop_name,
              owner_name: merch.owner_name,
              monthly_fee_usd: merch.monthly_fee_usd.toFixed(2),
              grace_days: merch.grace_days,
              days_overdue: 1,
              ai_credits_balance: merch.ai_credits_balance,
              amount_usd: merch.monthly_fee_usd.toFixed(2),
              reference: "MANUAL",
            }
          : {},
      });

      return NextResponse.json({ ok: true, log });
    }

    return NextResponse.json(
      { ok: false, error: `Unsupported action: ${String(body.action)}` },
      { status: 400 }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "Email automation failed.") },
      { status: 500 }
    );
  }
}
