import { NextResponse } from "next/server";
import {
  getIntegrationSettings,
  getPricingConfig,
  getProducts,
  savePricingConfig,
} from "@/lib/db";
import { validatePricingConfig, type PricingFormulaConfig } from "@/lib/pricing";
import { enforceApiSecurity, safeErrorMessage } from "@/lib/security";

export async function GET() {
  const products = getProducts();
  const pricingConfig = getPricingConfig();
  const integrations = getIntegrationSettings();

  return NextResponse.json({
    products,
    pricingConfig,
    shopName: integrations.shop_name,
  });
}

export async function POST(req: Request) {
  const denied = enforceApiSecurity(req);
  if (denied) return denied;
  try {
    const body = (await req.json()) as { pricingConfig?: PricingFormulaConfig };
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
      pricingConfig: getPricingConfig(),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "Failed to update pricing.") },
      { status: 400 }
    );
  }
}
