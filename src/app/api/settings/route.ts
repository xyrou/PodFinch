import { NextResponse } from "next/server";
import {
  getIntegrationSettings,
  getPricingConfig,
  maskIntegrationSettings,
  mergeIntegrationSettings,
  saveIntegrationSettings,
  savePricingConfig,
  type IntegrationSettings,
} from "@/lib/db";
import { validatePricingConfig, type PricingFormulaConfig } from "@/lib/pricing";
import { enforceApiSecurity, safeErrorMessage } from "@/lib/security";

export async function GET(req: Request) {
  const denied = enforceApiSecurity(req, {
    requireSameOrigin: false,
    requireAdmin: true,
  });
  if (denied) return denied;
  return NextResponse.json({
    integrations: maskIntegrationSettings(getIntegrationSettings()),
    pricingConfig: getPricingConfig(),
  });
}

export async function POST(req: Request) {
  const denied = enforceApiSecurity(req);
  if (denied) return denied;
  try {
    const body = (await req.json()) as {
      integrations?: Partial<IntegrationSettings>;
      pricingConfig?: PricingFormulaConfig;
    };

    if (body.integrations) {
      const current = getIntegrationSettings();
      const merged = mergeIntegrationSettings(current, body.integrations);
      saveIntegrationSettings(merged);
    }
    if (body.pricingConfig !== undefined) {
      const validated = validatePricingConfig(body.pricingConfig);
      if (!validated.ok) {
        return NextResponse.json(
          { ok: false, error: validated.error },
          { status: 400 }
        );
      }
      savePricingConfig(validated.value);
    }

    return NextResponse.json({
      ok: true,
      integrations: maskIntegrationSettings(getIntegrationSettings()),
      pricingConfig: getPricingConfig(),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "Failed to save settings.") },
      { status: 400 }
    );
  }
}
