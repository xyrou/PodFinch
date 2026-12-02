"use client";

import React, { useEffect, useState } from "react";
import type { MaskedIntegrationSettings } from "@/lib/db";
import {
  DEFAULT_COGS_CONFIG,
  DEFAULT_PRICING_CONFIG,
  type CogsConfig,
  type PricingFormulaConfig,
} from "@/lib/pricing";
import { useToast } from "@/components/ToastProvider";

interface BackupEntry {
  filename: string;
  sizeKb: number;
  createdAt: number;
}

export default function SettingsPage() {
  const toast = useToast();
  const [integrations, setIntegrations] =
    useState<MaskedIntegrationSettings | null>(null);
  const [pricing, setPricing] = useState<PricingFormulaConfig>(
    DEFAULT_PRICING_CONFIG
  );
  const [webhookUrl, setWebhookUrl] = useState<string>("/api/webhooks/stripe");
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [authEnabled, setAuthEnabled] = useState(false);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [creatingBackup, setCreatingBackup] = useState(false);

  const loadBackups = async () => {
    try {
      const res = await fetch("/api/backups");
      const data = await res.json();
      if (data.ok && Array.isArray(data.backups)) {
        setBackups(data.backups);
      }
    } catch {
      // ignore backup fetch error
    }
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      setWebhookUrl(`${window.location.origin}/api/webhooks/stripe`);
    }
    fetch("/api/settings")
      .then((r) => r.json())
      .then((data) => {
        if (data.integrations) setIntegrations(data.integrations);
        if (data.pricingConfig) setPricing(data.pricingConfig);
      })
      .catch(() => {
        setErrorMsg("Failed to load settings.");
      });

    fetch("/api/auth")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setAuthEnabled(Boolean(data.authEnabled));
      })
      .catch(() => {});

    loadBackups();
  }, []);

  const handleCreateBackup = async () => {
    setCreatingBackup(true);
    try {
      const res = await fetch("/api/backups", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to create SQLite backup.");
      }
      toast.success(
        `SQLite backup created: ${data.backup?.filename || "snapshot saved"}`
      );
      if (Array.isArray(data.backups)) {
        setBackups(data.backups);
      } else {
        await loadBackups();
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!integrations) return;
    setSaving(true);
    setSavedMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          integrations,
          pricingConfig: pricing,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to save settings.");
      }
      if (data.integrations) setIntegrations(data.integrations);
      if (data.pricingConfig) setPricing(data.pricingConfig);
      const msg = "Settings and pricing formulas saved successfully.";
      setSavedMsg(msg);
      toast.success(msg);
    } catch (err) {
      const msg = (err as Error).message;
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleCopyWebhook = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      toast.success("Copied Stripe webhook endpoint URL.");
    } catch {
      toast.error("Could not copy to clipboard.");
    }
  };

  if (!integrations) {
    return (
      <div className="py-16 text-center text-sm text-[#6a6a64]">
        Loading settings...
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-sm border border-[#dcd9ce] bg-white p-6">
        <div>
          <h1 className="text-xl font-bold text-[#1b1b19]">
            Pricing Formula &amp; GoShippo / Stripe Integration Settings
          </h1>
          <p className="mt-1 text-xs text-[#6a6a64]">
            Manage the 23&quot; wallpaper sq.ft pricing formula, 6mm wood wall
            decor width tiers, and your GoShippo / ShipStation / Stripe API
            credentials.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="rounded-sm bg-[#232a1c] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#2f3826] disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save All Settings"}
        </button>
      </div>

      {savedMsg && (
        <div className="rounded-sm border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-900">
          {savedMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-sm border border-red-200 bg-red-50 px-4 py-3 text-xs font-bold text-red-900">
          {errorMsg}
        </div>
      )}

      {/* Live Integration Status Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="rounded-sm border border-[#dcd9ce] bg-white px-4 py-3">
          <div className="text-[10px] font-bold uppercase tracking-wide text-[#6a6a64]">
            Stripe Checkout
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="font-bold text-[#1b1b19]">
              {integrations.secretStatus?.stripe_secret_key
                ? "Live Mode"
                : "Local Sandbox"}
            </span>
            <span
              className={`h-2 w-2 rounded-full ${
                integrations.secretStatus?.stripe_secret_key
                  ? "bg-emerald-600"
                  : "bg-amber-500"
              }`}
            />
          </div>
        </div>

        <div className="rounded-sm border border-[#dcd9ce] bg-white px-4 py-3">
          <div className="text-[10px] font-bold uppercase tracking-wide text-[#6a6a64]">
            GoShippo Shipping
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="font-bold text-[#1b1b19]">
              {integrations.secretStatus?.goshippo_api_token
                ? "Live API"
                : "Local UPS Sandbox"}
            </span>
            <span
              className={`h-2 w-2 rounded-full ${
                integrations.secretStatus?.goshippo_api_token
                  ? "bg-emerald-600"
                  : "bg-amber-500"
              }`}
            />
          </div>
        </div>

        <div className="rounded-sm border border-[#dcd9ce] bg-white px-4 py-3">
          <div className="text-[10px] font-bold uppercase tracking-wide text-[#6a6a64]">
            ShipStation Sync
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="font-bold text-[#1b1b19]">
              {integrations.shipstation_api_key?.trim() &&
              integrations.secretStatus?.shipstation_api_secret
                ? "Connected"
                : "Inactive"}
            </span>
            <span
              className={`h-2 w-2 rounded-full ${
                integrations.shipstation_api_key?.trim() &&
                integrations.secretStatus?.shipstation_api_secret
                  ? "bg-emerald-600"
                  : "bg-stone-300"
              }`}
            />
          </div>
        </div>

        <div className="rounded-sm border border-[#dcd9ce] bg-white px-4 py-3">
          <div className="text-[10px] font-bold uppercase tracking-wide text-[#6a6a64]">
            Workshop Origin
          </div>
          <div className="mt-1 font-bold text-[#1b1b19] truncate">
            {integrations.sender_city}, {integrations.sender_state}{" "}
            {integrations.sender_zip}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {/* Left: Wallpaper Formula & Wood Wall Decor Fixed Tiers */}
        <div className="space-y-5 rounded-sm border border-[#dcd9ce] bg-white p-6">
          <h2 className="border-b border-[#ebe9e1] pb-3 text-base font-bold text-[#1b1b19]">
            1. Wallpaper Pricing Formula &amp; Wood Wall Decor Price Tiers
          </h2>

          <div className="grid grid-cols-3 gap-3 text-xs">
            <div>
              <label className="font-bold text-[#4a4943]">
                Base Sq.Ft Rate ($ USD)
              </label>
              <input
                type="number"
                step="0.1"
                value={pricing.baseSqFtRateUsd}
                onChange={(e) =>
                  setPricing({
                    ...pricing,
                    baseSqFtRateUsd: parseFloat(e.target.value) || 6.8,
                  })
                }
                className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-2 font-bold"
              />
            </div>
            <div>
              <label className="font-bold text-[#4a4943]">
                20&quot;×15&quot; Sample Price ($)
              </label>
              <input
                type="number"
                step="0.5"
                value={pricing.samplePriceUsd}
                onChange={(e) =>
                  setPricing({
                    ...pricing,
                    samplePriceUsd: parseFloat(e.target.value) || 19,
                  })
                }
                className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-2 font-bold"
              />
            </div>
            <div>
              <label className="font-bold text-[#4a4943]">
                Store Discount (%)
              </label>
              <input
                type="number"
                min={0}
                max={80}
                value={pricing.discountPercent}
                onChange={(e) =>
                  setPricing({
                    ...pricing,
                    discountPercent: parseFloat(e.target.value) || 0,
                  })
                }
                className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-2 font-bold"
              />
            </div>
          </div>

          <div className="space-y-2 pt-2 text-xs">
            <div className="font-bold text-[#1b1b19]">
              Wallpaper Material Multipliers
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] text-[#6a6a64]">
                  Traditional Textile
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={pricing.materialMultipliers.traditional_nonwoven}
                  onChange={(e) =>
                    setPricing({
                      ...pricing,
                      materialMultipliers: {
                        ...pricing.materialMultipliers,
                        traditional_nonwoven: parseFloat(e.target.value) || 1.0,
                      },
                    })
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-1.5 font-semibold"
                />
              </div>
              <div>
                <label className="text-[11px] text-[#6a6a64]">
                  3M Smooth Vinyl
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={pricing.materialMultipliers["3m_vinyl"]}
                  onChange={(e) =>
                    setPricing({
                      ...pricing,
                      materialMultipliers: {
                        ...pricing.materialMultipliers,
                        "3m_vinyl": parseFloat(e.target.value) || 1.12,
                      },
                    })
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-1.5 font-semibold"
                />
              </div>
              <div>
                <label className="text-[11px] text-[#6a6a64]">
                  Peel &amp; Stick Canvas
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={pricing.materialMultipliers.textured_peel_stick}
                  onChange={(e) =>
                    setPricing({
                      ...pricing,
                      materialMultipliers: {
                        ...pricing.materialMultipliers,
                        textured_peel_stick: parseFloat(e.target.value) || 1.18,
                      },
                    })
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-1.5 font-semibold"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2 border-t border-[#ebe9e1] pt-4 text-xs">
            <div className="font-bold text-[#1b1b19]">
              6mm Wood Wall Decor Fixed Widths &amp; List Prices (12&quot; – 46&quot;)
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {pricing.woodSignTiers.map((tier, idx) => (
                <div
                  key={tier.widthIn}
                  className="rounded border border-[#dcd9ce] bg-[#f5f5f2] p-2.5"
                >
                  <div className="font-bold text-[#1b1b19]">
                    {tier.widthIn}&quot; Width
                  </div>
                  <label className="text-[10px] text-[#6a6a64]">
                    List Price ($ USD)
                  </label>
                  <input
                    type="number"
                    value={tier.listPriceUsd}
                    onChange={(e) => {
                      const next = [...pricing.woodSignTiers];
                      next[idx] = {
                        ...tier,
                        listPriceUsd: parseFloat(e.target.value) || 50,
                      };
                      setPricing({ ...pricing, woodSignTiers: next });
                    }}
                    className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2 py-1 font-bold"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Estimated Unit COGS, Shipping & Stripe Fee Parameters */}
          <div className="space-y-2 border-t border-[#ebe9e1] pt-4 text-xs">
            <div className="font-bold text-[#1b1b19]">
              Estimated Unit COGS, Shipping &amp; Payment Fees (Analytics)
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {(
                [
                  ["wallpaperSqFtCostUsd", "Wallpaper ($/sq.ft)"],
                  ["woodSignBaseCostUsd", "Wood Sign Base ($)"],
                  ["woodSignPerWidthInUsd", "Wood Sign ($/width-in)"],
                  ["stickerSqFtCostUsd", "Sticker ($/sq.ft)"],
                  ["posterSqFtCostUsd", "Poster ($/sq.ft)"],
                  ["sampleFlatCostUsd", "Sample Flat ($)"],
                  ["avgShippingCostUsd", "Avg Shipping ($/order)"],
                  ["stripeFeePercent", "Payment Fee (%)"],
                  ["stripeFeeFixedUsd", "Payment Fixed ($/order)"],
                  ["usdTryRate", "USD / TRY Exchange Rate"],
                ] as Array<[keyof CogsConfig, string]>
              ).map(([field, label]) => {
                const cogsObj = {
                  ...DEFAULT_COGS_CONFIG,
                  ...(pricing.cogs ?? {}),
                };
                return (
                  <div key={field}>
                    <label className="text-[11px] text-[#6a6a64]">
                      {label}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.05"
                      value={cogsObj[field]}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setPricing({
                          ...pricing,
                          cogs: {
                            ...cogsObj,
                            [field]: Number.isFinite(val) ? val : 0,
                          },
                        });
                      }}
                      className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 font-semibold"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: GoShippo, ShipStation, Stripe & Houston Workshop Address */}
        <div className="space-y-5 rounded-sm border border-[#dcd9ce] bg-white p-6 text-xs">
          <h2 className="border-b border-[#ebe9e1] pb-3 text-base font-bold text-[#1b1b19]">
            2. GoShippo, ShipStation, Stripe &amp; Houston Origin Address
          </h2>

          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2">
                <label className="font-bold text-[#1b1b19]">
                  GoShippo API Token (Live UPS Labels &amp; Store Order Sync)
                </label>
                {integrations.secretStatus?.goshippo_api_token && (
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                    Saved ✓
                  </span>
                )}
              </div>
              <div className="mt-1 flex gap-1.5">
                <input
                  type="password"
                  value={integrations.goshippo_api_token}
                  onChange={(e) =>
                    setIntegrations({
                      ...integrations,
                      goshippo_api_token: e.target.value,
                    })
                  }
                  placeholder="shippo_live_... or shippo_test_..."
                  className="w-full rounded border border-[#dcd9ce] px-3 py-2 font-mono"
                />
                {integrations.goshippo_api_token && (
                  <button
                    type="button"
                    onClick={() =>
                      setIntegrations({
                        ...integrations,
                        goshippo_api_token: "",
                        secretStatus: {
                          ...integrations.secretStatus,
                          goshippo_api_token: false,
                        },
                      })
                    }
                    className="shrink-0 rounded border border-[#dcd9ce] bg-[#f5f5f2] px-2.5 text-[11px] font-semibold text-[#4a4943] hover:bg-[#ebe9e1]"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-[#1b1b19]">
                  ShipStation API Key (Optional)
                </label>
                <input
                  type="text"
                  value={integrations.shipstation_api_key}
                  onChange={(e) =>
                    setIntegrations({
                      ...integrations,
                      shipstation_api_key: e.target.value,
                    })
                  }
                  placeholder="ShipStation API Key"
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="font-bold text-[#1b1b19]">
                    ShipStation API Secret
                  </label>
                  {integrations.secretStatus?.shipstation_api_secret && (
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                      Saved ✓
                    </span>
                  )}
                </div>
                <div className="mt-1 flex gap-1.5">
                  <input
                    type="password"
                    value={integrations.shipstation_api_secret}
                    onChange={(e) =>
                      setIntegrations({
                        ...integrations,
                        shipstation_api_secret: e.target.value,
                      })
                    }
                    placeholder="ShipStation API Secret"
                    className="w-full rounded border border-[#dcd9ce] px-3 py-2 font-mono"
                  />
                  {integrations.shipstation_api_secret && (
                    <button
                      type="button"
                      onClick={() =>
                        setIntegrations({
                          ...integrations,
                          shipstation_api_secret: "",
                          secretStatus: {
                            ...integrations.secretStatus,
                            shipstation_api_secret: false,
                          },
                        })
                      }
                      className="shrink-0 rounded border border-[#dcd9ce] bg-[#f5f5f2] px-2 text-[11px] font-semibold text-[#4a4943] hover:bg-[#ebe9e1]"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="font-bold text-[#1b1b19]">
                    Stripe Secret Key (Storefront Checkout)
                  </label>
                  {integrations.secretStatus?.stripe_secret_key && (
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                      Saved ✓
                    </span>
                  )}
                </div>
                <div className="mt-1 flex gap-1.5">
                  <input
                    type="password"
                    value={integrations.stripe_secret_key}
                    onChange={(e) =>
                      setIntegrations({
                        ...integrations,
                        stripe_secret_key: e.target.value,
                      })
                    }
                    placeholder="sk_live_... or sk_test_..."
                    className="w-full rounded border border-[#dcd9ce] px-3 py-2 font-mono"
                  />
                  {integrations.stripe_secret_key && (
                    <button
                      type="button"
                      onClick={() =>
                        setIntegrations({
                          ...integrations,
                          stripe_secret_key: "",
                          secretStatus: {
                            ...integrations.secretStatus,
                            stripe_secret_key: false,
                          },
                        })
                      }
                      className="shrink-0 rounded border border-[#dcd9ce] bg-[#f5f5f2] px-2 text-[11px] font-semibold text-[#4a4943] hover:bg-[#ebe9e1]"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="font-bold text-[#1b1b19]">
                    Stripe Webhook Secret
                  </label>
                  {integrations.secretStatus?.stripe_webhook_secret && (
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                      Saved ✓
                    </span>
                  )}
                </div>
                <div className="mt-1 flex gap-1.5">
                  <input
                    type="password"
                    value={integrations.stripe_webhook_secret}
                    onChange={(e) =>
                      setIntegrations({
                        ...integrations,
                        stripe_webhook_secret: e.target.value,
                      })
                    }
                    placeholder="whsec_..."
                    className="w-full rounded border border-[#dcd9ce] px-3 py-2 font-mono"
                  />
                  {integrations.stripe_webhook_secret && (
                    <button
                      type="button"
                      onClick={() =>
                        setIntegrations({
                          ...integrations,
                          stripe_webhook_secret: "",
                          secretStatus: {
                            ...integrations.secretStatus,
                            stripe_webhook_secret: false,
                          },
                        })
                      }
                      className="shrink-0 rounded border border-[#dcd9ce] bg-[#f5f5f2] px-2 text-[11px] font-semibold text-[#4a4943] hover:bg-[#ebe9e1]"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div>
              <label className="font-bold text-[#1b1b19]">
                Stripe Webhook Endpoint (checkout.session.completed)
              </label>
              <div className="mt-1 flex gap-1.5">
                <input
                  type="text"
                  readOnly
                  value={webhookUrl}
                  className="w-full rounded border border-[#dcd9ce] bg-[#f5f5f2] px-3 py-2 font-mono text-[11px] text-[#4a4943]"
                />
                <button
                  type="button"
                  onClick={handleCopyWebhook}
                  className="shrink-0 rounded border border-[#dcd9ce] bg-white px-3 text-[11px] font-bold text-[#1b1b19] hover:bg-[#ebe9e1]"
                >
                  Copy URL
                </button>
              </div>
            </div>

            <div>
              <label className="font-bold text-[#1b1b19]">
                Store Name (Shown on Order Receipts)
              </label>
              <input
                type="text"
                value={integrations.shop_name}
                onChange={(e) =>
                  setIntegrations({
                    ...integrations,
                    shop_name: e.target.value,
                  })
                }
                className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-2 font-bold"
              />
            </div>

            <div className="border-t border-[#ebe9e1] pt-3 space-y-2.5">
              <div className="font-bold text-[#1b1b19]">
                Production Partner &amp; UPS Ship-From Address (Houston, TX 77096)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={integrations.sender_company}
                  onChange={(e) =>
                    setIntegrations({
                      ...integrations,
                      sender_company: e.target.value,
                    })
                  }
                  placeholder="Company / Shipper Name"
                  className="rounded border border-[#dcd9ce] px-3 py-1.5"
                />
                <input
                  type="text"
                  value={integrations.sender_phone}
                  onChange={(e) =>
                    setIntegrations({
                      ...integrations,
                      sender_phone: e.target.value,
                    })
                  }
                  placeholder="Phone Number"
                  className="rounded border border-[#dcd9ce] px-3 py-1.5"
                />
              </div>
              <input
                type="text"
                value={integrations.sender_street1}
                onChange={(e) =>
                  setIntegrations({
                    ...integrations,
                    sender_street1: e.target.value,
                  })
                }
                placeholder="Street Address"
                className="w-full rounded border border-[#dcd9ce] px-3 py-1.5"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={integrations.sender_city}
                  onChange={(e) =>
                    setIntegrations({
                      ...integrations,
                      sender_city: e.target.value,
                    })
                  }
                  placeholder="City"
                  className="rounded border border-[#dcd9ce] px-3 py-1.5"
                />
                <input
                  type="text"
                  value={integrations.sender_state}
                  onChange={(e) =>
                    setIntegrations({
                      ...integrations,
                      sender_state: e.target.value,
                    })
                  }
                  placeholder="State"
                  className="rounded border border-[#dcd9ce] px-3 py-1.5"
                />
                <input
                  type="text"
                  value={integrations.sender_zip}
                  onChange={(e) =>
                    setIntegrations({
                      ...integrations,
                      sender_zip: e.target.value,
                    })
                  }
                  placeholder="ZIP Code"
                  className="rounded border border-[#dcd9ce] px-3 py-1.5"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Security & Atomic SQLite Database Backups */}
      <div className="rounded-sm border border-[#dcd9ce] bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ebe9e1] pb-3">
          <div>
            <h2 className="text-sm font-bold text-[#1b1b19]">
              Security &amp; Database Backups (SQLite VACUUM INTO)
            </h2>
            <p className="mt-0.5 text-[11px] text-[#6a6a64]">
              Admin session status and atomic snapshots stored in{" "}
              <code>data/backups/</code> (keeps latest 10 snapshots).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                authEnabled
                  ? "bg-emerald-100 text-emerald-900"
                  : "bg-amber-100 text-amber-900"
              }`}
            >
              {authEnabled
                ? "Admin Auth Enabled (PODFINCH_ADMIN_TOKEN)"
                : "Local Open Mode (Unset Token)"}
            </span>
            <button
              type="button"
              onClick={handleCreateBackup}
              disabled={creatingBackup}
              className="rounded-sm bg-[#232a1c] px-4 py-2 text-xs font-bold text-white hover:bg-[#2f3826] disabled:opacity-50"
            >
              {creatingBackup
                ? "Creating Snapshot..."
                : "Create SQLite Backup Now"}
            </button>
          </div>
        </div>

        {backups.length === 0 ? (
          <div className="rounded border border-dashed border-[#dcd9ce] bg-[#f5f5f2] px-4 py-5 text-center text-xs text-[#6a6a64]">
            No backups recorded yet. Click &quot;Create SQLite Backup Now&quot;
            to write an atomic snapshot.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#ebe9e1] text-[10px] uppercase tracking-wider text-[#6a6a64]">
                <tr>
                  <th className="py-2 pr-3">Snapshot Filename</th>
                  <th className="py-2 px-3">Size</th>
                  <th className="py-2 pl-3 text-right">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f5f5f2]">
                {backups.map((b) => (
                  <tr key={b.filename}>
                    <td className="py-2 pr-3 font-mono text-[11px] font-semibold text-[#1b1b19]">
                      {b.filename}
                    </td>
                    <td className="py-2 px-3 text-[#4a4943]">
                      {b.sizeKb} KB
                    </td>
                    <td className="py-2 pl-3 text-right text-[#6a6a64]">
                      {new Date(b.createdAt * 1000).toLocaleString("en-US")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </form>
  );
}
