"use client";

import React, { useEffect, useMemo, useState } from "react";
import type {
  AiCreditLedgerRecord,
  AiToolPricingRecord,
  EmailLogRecord,
  EmailTemplateRecord,
  MaskedEmailPlatformSettings,
  MerchantAccountRecord,
  MerchantPaymentRecord,
  ProductRecord,
} from "@/lib/db";
import type { StoreSalesSummary } from "@/lib/platformAdmin";
import type { MerchantTier } from "@/lib/pricing";
import { ProductManageModal } from "@/components/ProductManageModal";
import { VariantsCatalogPanel } from "@/components/VariantsCatalogPanel";
import { useToast } from "@/components/ToastProvider";

interface HydratedMerchant extends MerchantAccountRecord {
  payments: MerchantPaymentRecord[];
  totalPaidUsd: number;
  daysOverdue: number;
  pendingSweepAction: string;
  salesSummary: StoreSalesSummary;
}

interface OverviewKpis {
  totalStores: number;
  activeCount: number;
  graceCount: number;
  suspendedCount: number;
  closedCount: number;
  mrrUsd: number;
  totalCollectedUsd: number;
  totalAiCreditsUsed: number;
}

type AdminTab =
  | "MERCHANTS"
  | "CATALOG_SKUS"
  | "STORE_SALES"
  | "AI_CREDITS"
  | "EMAILS"
  | "LIFECYCLE";

function parseAliasesCsv(raw?: string): string {
  if (!raw) return "";
  try {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) return arr.join(", ");
  } catch {
    return raw;
  }
  return "";
}

export default function PlatformAdminPage() {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>("MERCHANTS");

  const [kpis, setKpis] = useState<OverviewKpis | null>(null);
  const [merchants, setMerchants] = useState<HydratedMerchant[]>([]);
  const [salesBreakdown, setSalesBreakdown] = useState<StoreSalesSummary[]>([]);
  const [aiTools, setAiTools] = useState<AiToolPricingRecord[]>([]);
  const [creditLedger, setCreditLedger] = useState<AiCreditLedgerRecord[]>([]);
  const [emailTemplates, setEmailTemplates] = useState<EmailTemplateRecord[]>(
    []
  );
  const [emailLogs, setEmailLogs] = useState<EmailLogRecord[]>([]);
  const [emailSettings, setEmailSettings] =
    useState<MaskedEmailPlatformSettings | null>(null);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [variantCount, setVariantCount] = useState(0);

  // Catalog & SKUs tab state
  const [productTypeFilter, setProductTypeFilter] = useState("ALL");
  const [productSearch, setProductSearch] = useState("");
  const [manageProductOpen, setManageProductOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductRecord | null>(
    null
  );
  const [inlineSkuProdId, setInlineSkuProdId] = useState<string | null>(null);
  const [inlineSkuVal, setInlineSkuVal] = useState("");
  const [inlineAliasesVal, setInlineAliasesVal] = useState("");
  const [confirmDeleteProdId, setConfirmDeleteProdId] = useState<string | null>(
    null
  );

  // Filters & dropdown expansions
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [expandedPayments, setExpandedPayments] = useState<
    Record<string, boolean>
  >({});
  const [selectedStoreFilter, setSelectedStoreFilter] = useState("ALL");

  // Add Store Modal
  const [addStoreOpen, setAddStoreOpen] = useState(false);
  const [newShopName, setNewShopName] = useState("");
  const [newOwnerName, setNewOwnerName] = useState("");
  const [newOwnerEmail, setNewOwnerEmail] = useState("");
  const [newTier, setNewTier] = useState<MerchantTier>("BRONZE");
  const [newMonthlyFee, setNewMonthlyFee] = useState("29");
  const [newGraceDays, setNewGraceDays] = useState("5");
  const [newInitialCredits, setNewInitialCredits] = useState("100");
  const [newOverdueDays, setNewOverdueDays] = useState("0");

  // Record Payment Modal
  const [paymentModalMerchant, setPaymentModalMerchant] =
    useState<HydratedMerchant | null>(null);
  const [payAmount, setPayAmount] = useState("49");
  const [payDate, setPayDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [payType, setPayType] = useState<
    "SUBSCRIPTION" | "ORDER_FULFILLMENT" | "AI_CREDITS" | "ADJUSTMENT"
  >("SUBSCRIPTION");
  const [payMethod, setPayMethod] = useState("Stripe Card •••• 4242");
  const [payRef, setPayRef] = useState("");

  // AI Credits adjustment
  const [topupMerchantId, setTopupMerchantId] = useState("");
  const [topupDelta, setTopupDelta] = useState("100");
  const [topupRecordPayment, setTopupRecordPayment] = useState(true);
  const [simToolKey, setSimToolKey] = useState("ai_mockup_gen");

  // Email Templates & Outbox
  const [editingTplKey, setEditingTplKey] = useState("BILLING_REMINDER_DAY1");
  const [tplSubject, setTplSubject] = useState("");
  const [tplBody, setTplBody] = useState("");
  const [testEmailTo, setTestEmailTo] = useState("");
  const [testEmailMerchantId, setTestEmailMerchantId] = useState("");

  // Permanent Delete Confirmation
  const [deleteTarget, setDeleteTarget] = useState<HydratedMerchant | null>(
    null
  );
  const [deleteConfirmInput, setDeleteConfirmInput] = useState("");

  const loadOverview = async () => {
    try {
      const res = await fetch("/api/admin/overview");
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to load admin overview.");
      }
      setKpis(data.kpis);
      setMerchants(data.merchants ?? []);
      setSalesBreakdown(data.salesBreakdown ?? []);
      setAiTools(data.aiTools ?? []);
      setCreditLedger(data.creditLedger ?? []);
      setEmailTemplates(data.emailTemplates ?? []);
      setEmailLogs(data.emailLogs ?? []);
      setEmailSettings(data.emailSettings ?? null);
      setProducts(data.products ?? []);
      setVariantCount(Number(data.variantCount ?? 0));

      if (!topupMerchantId && data.merchants?.[0]?.id) {
        setTopupMerchantId(data.merchants[0].id);
        setTestEmailMerchantId(data.merchants[0].id);
        setTestEmailTo(data.merchants[0].owner_email);
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const found = emailTemplates.find(
      (t) => t.template_key === editingTplKey
    );
    if (found) {
      setTplSubject(found.subject);
      setTplBody(found.body);
    }
  }, [editingTplKey, emailTemplates]);

  const filteredMerchants = useMemo(() => {
    const q = search.trim().toLowerCase();
    return merchants.filter((m) => {
      if (statusFilter !== "ALL" && m.account_status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        m.shop_name.toLowerCase().includes(q) ||
        m.owner_name.toLowerCase().includes(q) ||
        m.owner_email.toLowerCase().includes(q)
      );
    });
  }, [merchants, statusFilter, search]);

  const filteredSales = useMemo(() => {
    if (selectedStoreFilter === "ALL") return salesBreakdown;
    return salesBreakdown.filter((s) => s.merchantId === selectedStoreFilter);
  }, [salesBreakdown, selectedStoreFilter]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (productTypeFilter !== "ALL" && p.product_type !== productTypeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        (p.sku ?? "").toLowerCase().includes(q) ||
        (p.sku_aliases ?? "").toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q)
      );
    });
  }, [products, productTypeFilter, productSearch]);

  const handleSaveInlineSku = async (prod: ProductRecord) => {
    const cleanSku = inlineSkuVal.trim().toUpperCase();
    if (!cleanSku) {
      toast.error("SKU cannot be empty.");
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("id", prod.id);
      fd.append("title", prod.title);
      fd.append("subtitle", prod.subtitle);
      fd.append("product_type", prod.product_type);
      fd.append("default_w_in", String(prod.default_w_in));
      fd.append("default_h_in", String(prod.default_h_in));
      fd.append("repeat_in", String(prod.repeat_in || 24));
      fd.append("tags", parseAliasesCsv(prod.tags));
      fd.append("sku", cleanSku);
      fd.append("sku_aliases", inlineAliasesVal);

      const res = await fetch("/api/catalog/products", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to update SKU.");
      }
      setProducts(data.products ?? []);
      setInlineSkuProdId(null);
      toast.success(`Updated SKU for "${prod.title}" to ${cleanSku}.`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveProduct = async (prod: ProductRecord) => {
    setBusy(true);
    try {
      const res = await fetch(
        `/api/catalog/products?id=${encodeURIComponent(prod.id)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to remove product.");
      }
      setProducts(data.products ?? []);
      setConfirmDeleteProdId(null);
      toast.info(`Removed "${prod.title}" from catalog.`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const runMerchantAction = async (
    payload: Record<string, unknown>,
    successMsg: string
  ) => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/merchants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Action failed.");
      }
      toast.success(successMsg);
      await loadOverview();
      return data;
    } catch (err) {
      toast.error((err as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleRunSweep = async () => {
    const data = await runMerchantAction(
      { action: "run_overdue_sweep" },
      "Completed billing grace-period & auto-suspend sweep."
    );
    if (data?.sweep) {
      toast.info(
        `Sweep: ${data.sweep.suspendedIds?.length ?? 0} suspended, ${data.sweep.remindedIds?.length ?? 0} reminded, ${data.sweep.emailsQueued ?? 0} emails logged.`
      );
    }
  };

  const handleCreateStore = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await runMerchantAction(
      {
        action: "create_merchant",
        shop_name: newShopName,
        owner_name: newOwnerName,
        owner_email: newOwnerEmail,
        tier: newTier,
        monthly_fee_usd: Number(newMonthlyFee),
        grace_days: Number(newGraceDays),
        ai_credits_balance: Number(newInitialCredits),
        overdueDays: Number(newOverdueDays),
      },
      `Created merchant store "${newShopName}".`
    );
    if (res) {
      setAddStoreOpen(false);
      setNewShopName("");
      setNewOwnerName("");
      setNewOwnerEmail("");
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalMerchant) return;
    const res = await runMerchantAction(
      {
        action: "record_payment",
        merchantId: paymentModalMerchant.id,
        amount_usd: Number(payAmount),
        payment_date: payDate,
        payment_type: payType,
        payment_method: payMethod,
        reference: payRef,
      },
      `Recorded $${payAmount} USD payment for ${paymentModalMerchant.shop_name}.`
    );
    if (res) {
      setPaymentModalMerchant(null);
      setPayRef("");
    }
  };

  const handleSaveToolPricing = async (tool: AiToolPricingRecord) => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/ai-credits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_tool_pricing",
          tool_key: tool.tool_key,
          name: tool.name,
          credits_per_run: Number(tool.credits_per_run),
          usd_per_credit: Number(tool.usd_per_credit),
          enabled: tool.enabled === 1,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Save failed.");
      toast.success(`Updated pricing for ${tool.name}.`);
      await loadOverview();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleAdjustCredits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topupMerchantId) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/ai-credits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "adjust_credits",
          merchantId: topupMerchantId,
          creditsDelta: Number(topupDelta),
          recordPayment: topupRecordPayment,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Adjustment failed.");
      toast.success(`Updated AI credit balance.`);
      await loadOverview();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSimulateAiTool = async (merchantId: string) => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/ai-credits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "simulate_tool_usage",
          merchantId,
          tool_key: simToolKey,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Execution failed.");
      toast.success(
        `Ran ${simToolKey}: deducted ${data.creditsCharged} credits ($${data.usdCharged}).`
      );
      await loadOverview();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEmailSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailSettings) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/emails", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_email_settings",
          settings: emailSettings,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Save failed.");
      setEmailSettings(data.emailSettings);
      toast.success("Saved email automation & billing rules.");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTemplate = async (sendNow: boolean) => {
    setBusy(true);
    try {
      const resSave = await fetch("/api/admin/emails", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_template",
          template_key: editingTplKey,
          subject: tplSubject,
          body: tplBody,
          enabled: true,
        }),
      });
      const dSave = await resSave.json();
      if (!resSave.ok || !dSave.ok) {
        throw new Error(dSave.error || "Template save failed.");
      }
      if (sendNow) {
        const resSend = await fetch("/api/admin/emails", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "send_manual_email",
            merchantId: testEmailMerchantId || null,
            to: testEmailTo,
            template_key: editingTplKey,
            subject: tplSubject,
            body: tplBody,
          }),
        });
        const dSend = await resSend.json();
        if (!resSend.ok || !dSend.ok) {
          throw new Error(dSend.error || "Test send failed.");
        }
        toast.success(`Sent/logged email to ${testEmailTo}.`);
      } else {
        toast.success(`Saved template ${editingTplKey}.`);
      }
      await loadOverview();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading || !kpis) {
    return (
      <div className="py-16 text-center text-xs text-[#6a6a64]">
        Loading Platform Admin console...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-sm border border-[#dcd9ce] bg-white p-6">
        <div>
          <h1 className="text-xl font-bold text-[#1b1b19]">
            Platform Admin — Billing, Store Sales, AI Credits &amp; Email
            Automation
          </h1>
          <p className="mt-1 text-xs text-[#6a6a64]">
            Monitor monthly subscriptions, auto-suspend unpaid stores after 5
            days, inspect dated payments and per-store product sales, and meter
            AI tool credits.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleRunSweep}
            className="rounded-sm border border-amber-400 bg-amber-100 px-3.5 py-2 text-xs font-bold text-amber-950 hover:bg-amber-200 disabled:opacity-50"
          >
            Run 5-Day Auto-Suspend &amp; Email Sweep
          </button>
          <button
            type="button"
            onClick={() => setAddStoreOpen(true)}
            className="rounded-sm bg-[#232a1c] px-4 py-2 text-xs font-bold text-white hover:bg-[#2f3826]"
          >
            + Add Merchant Store
          </button>
        </div>
      </div>

      {/* 5 KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-sm border border-[#dcd9ce] bg-white p-4">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#6a6a64]">
            Active Stores &amp; MRR
          </div>
          <div className="mt-1 text-xl font-extrabold text-[#1b1b19]">
            ${kpis.mrrUsd.toFixed(2)}/mo
          </div>
          <div className="mt-0.5 text-[11px] text-[#6a6a64]">
            {kpis.activeCount} active &middot; {kpis.totalStores} total stores
          </div>
        </div>

        <div className="rounded-sm border border-amber-300 bg-amber-50/70 p-4">
          <div className="text-[10px] font-bold uppercase tracking-wider text-amber-900">
            Overdue / Grace Period
          </div>
          <div className="mt-1 text-xl font-extrabold text-amber-950">
            {kpis.graceCount}
          </div>
          <div className="mt-0.5 text-[11px] text-amber-800">
            5-day auto-suspend grace rule
          </div>
        </div>

        <div className="rounded-sm border border-red-200 bg-red-50/60 p-4">
          <div className="text-[10px] font-bold uppercase tracking-wider text-red-900">
            Suspended / Closed
          </div>
          <div className="mt-1 text-xl font-extrabold text-red-800">
            {kpis.suspendedCount} / {kpis.closedCount}
          </div>
          <div className="mt-0.5 text-[11px] text-red-700">
            AI tools &amp; billing blocked
          </div>
        </div>

        <div className="rounded-sm border border-[#dcd9ce] bg-white p-4">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#6a6a64]">
            Total Payments Collected
          </div>
          <div className="mt-1 text-xl font-extrabold text-emerald-800">
            ${kpis.totalCollectedUsd.toFixed(2)}
          </div>
          <div className="mt-0.5 text-[11px] text-[#6a6a64]">
            Subscriptions, fulfillment &amp; credits
          </div>
        </div>

        <div className="rounded-sm border border-[#dcd9ce] bg-white p-4">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#6a6a64]">
            AI Credits Consumed
          </div>
          <div className="mt-1 text-xl font-extrabold text-[#1b1b19]">
            {kpis.totalAiCreditsUsed.toLocaleString("en-US")} cr
          </div>
          <div className="mt-0.5 text-[11px] text-[#6a6a64]">
            {emailLogs.length} automated email log(s)
          </div>
        </div>
      </div>

      {/* Tabs Navigation */}
      <div className="flex flex-wrap gap-2 border-b border-[#dcd9ce] pb-3">
        {(
          [
            { id: "MERCHANTS", label: "Merchants & Billing" },
            {
              id: "CATALOG_SKUS",
              label: `Catalog & SKUs (${products.length} / ${variantCount})`,
            },
            { id: "STORE_SALES", label: "Store Sales Breakdown" },
            { id: "AI_CREDITS", label: "AI Tools & Credits" },
            { id: "EMAILS", label: "Email Automation & Outbox" },
            { id: "LIFECYCLE", label: "Account Lifecycle & Deletion" },
          ] as Array<{ id: AdminTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-md px-3.5 py-2 text-xs font-bold transition ${
              activeTab === tab.id
                ? "bg-[#232a1c] text-white"
                : "border border-[#dcd9ce] bg-white text-[#4a4943] hover:bg-[#ebe9e1]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: MERCHANTS & BILLING WITH DATED PAYMENT DROPDOWN */}
      {activeTab === "MERCHANTS" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-sm border border-[#dcd9ce] bg-white p-3 text-xs">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5 font-semibold"
            >
              <option value="ALL">All Account Statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="GRACE_PERIOD">GRACE_PERIOD (Overdue)</option>
              <option value="SUSPENDED">SUSPENDED</option>
              <option value="CLOSED">CLOSED</option>
            </select>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search store name, owner, or email..."
              className="flex-1 min-w-[200px] rounded border border-[#dcd9ce] px-3 py-1.5"
            />
          </div>

          <div className="overflow-x-auto rounded-sm border border-[#dcd9ce] bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dcd9ce] bg-[#f5f5f2] text-[10px] uppercase tracking-wider text-[#6a6a64]">
                <tr>
                  <th className="p-3">Store / Owner</th>
                  <th className="p-3">Plan &amp; Fee</th>
                  <th className="p-3">Billing &amp; Grace Status</th>
                  <th className="p-3">Store Sales</th>
                  <th className="p-3">AI Credits</th>
                  <th className="p-3">Total Paid (History Dropdown)</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ebe9e1]">
                {filteredMerchants.map((m) => {
                  const isOpen = Boolean(expandedPayments[m.id]);
                  const badgeCls =
                    m.account_status === "ACTIVE"
                      ? "bg-emerald-100 text-emerald-900"
                      : m.account_status === "GRACE_PERIOD"
                        ? "bg-amber-100 text-amber-900"
                        : m.account_status === "SUSPENDED"
                          ? "bg-red-100 text-red-900"
                          : "bg-stone-200 text-stone-800";

                  return (
                    <React.Fragment key={m.id}>
                      <tr className="hover:bg-[#faf9f6]">
                        <td className="p-3">
                          <div className="font-bold text-[#1b1b19]">
                            {m.shop_name}
                          </div>
                          <div className="text-[11px] text-[#6a6a64]">
                            {m.owner_name} &middot; {m.owner_email}
                          </div>
                        </td>
                        <td className="p-3">
                          <span className="rounded bg-[#ebe9e1] px-1.5 py-0.5 text-[10px] font-bold text-[#1b1b19]">
                            {m.tier}
                          </span>
                          <div className="mt-1 font-bold text-[#1b1b19]">
                            ${m.monthly_fee_usd.toFixed(2)}/mo
                          </div>
                        </td>
                        <td className="p-3 space-y-1">
                          <span
                            className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold ${badgeCls}`}
                          >
                            {m.account_status} ({m.billing_status})
                          </span>
                          {m.billing_status === "OVERDUE" && (
                            <div className="text-[11px] font-bold text-amber-800">
                              Day {m.daysOverdue} of {m.grace_days} grace
                              {m.daysOverdue >= m.grace_days
                                ? " — Suspend Ready!"
                                : ""}
                            </div>
                          )}
                          {m.billing_status === "PAID" && (
                            <div className="text-[10px] text-[#6a6a64]">
                              Next due:{" "}
                              {new Date(m.next_due_at * 1000)
                                .toISOString()
                                .slice(0, 10)}
                            </div>
                          )}
                        </td>
                        <td className="p-3">
                          <div className="font-bold text-[#1b1b19]">
                            ${m.salesSummary.totalOrderRevenueUsd.toFixed(2)}
                          </div>
                          <div className="text-[10px] text-[#6a6a64]">
                            {m.salesSummary.totalOrders} orders &middot;{" "}
                            {m.salesSummary.totalUnitsSold} units
                          </div>
                        </td>
                        <td className="p-3">
                          <span className="font-mono font-bold text-[#1b1b19]">
                            {m.ai_credits_balance} cr
                          </span>
                          <div className="text-[10px] text-[#6a6a64]">
                            {m.ai_credits_used} used
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="font-extrabold text-emerald-800">
                            ${m.totalPaidUsd.toFixed(2)}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPayments((prev) => ({
                                ...prev,
                                [m.id]: !prev[m.id],
                              }))
                            }
                            className="mt-0.5 inline-flex items-center gap-1 rounded border border-[#dcd9ce] bg-[#f5f5f2] px-2 py-0.5 text-[10px] font-bold text-[#1b1b19] hover:bg-[#ebe9e1]"
                          >
                            {isOpen ? "▴ Hide" : "▾ View"} {m.payments.length}{" "}
                            payment(s)
                          </button>
                        </td>
                        <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setPaymentModalMerchant(m);
                              setPayAmount(String(m.monthly_fee_usd));
                            }}
                            className="rounded bg-[#84e12e] px-2 py-1 text-[10px] font-bold text-[#1b1b19] hover:bg-[#74cc24]"
                          >
                            + Payment
                          </button>
                          {m.billing_status === "PAID" && (
                            <button
                              type="button"
                              onClick={() =>
                                runMerchantAction(
                                  {
                                    action: "mark_unpaid",
                                    merchantId: m.id,
                                    overdueDays: 6,
                                  },
                                  `Marked ${m.shop_name} overdue (6 days).`
                                )
                              }
                              className="rounded border border-[#dcd9ce] bg-white px-2 py-1 text-[10px] font-bold text-amber-900 hover:bg-amber-50"
                            >
                              Simulate Overdue
                            </button>
                          )}
                          {m.account_status === "SUSPENDED" ? (
                            <button
                              type="button"
                              onClick={() =>
                                runMerchantAction(
                                  {
                                    action: "reactivate_account",
                                    merchantId: m.id,
                                  },
                                  `Reactivated ${m.shop_name}.`
                                )
                              }
                              className="rounded bg-[#232a1c] px-2 py-1 text-[10px] font-bold text-white"
                            >
                              Reactivate
                            </button>
                          ) : (
                            m.account_status !== "CLOSED" && (
                              <button
                                type="button"
                                onClick={() =>
                                  runMerchantAction(
                                    {
                                      action: "suspend_account",
                                      merchantId: m.id,
                                    },
                                    `Suspended ${m.shop_name}.`
                                  )
                                }
                                className="rounded border border-red-200 bg-red-50 px-2 py-1 text-[10px] font-bold text-red-800 hover:bg-red-100"
                              >
                                Suspend
                              </button>
                            )
                          )}
                        </td>
                      </tr>

                      {/* Expandable Dated Payment History Dropdown Row */}
                      {isOpen && (
                        <tr className="bg-[#faf9f6]">
                          <td colSpan={7} className="px-6 py-3">
                            <div className="rounded border border-[#dcd9ce] bg-white p-3">
                              <div className="mb-2 flex items-center justify-between text-[11px] font-bold text-[#1b1b19]">
                                <span>
                                  Dated Payment History — {m.shop_name} (Total:{" "}
                                  ${m.totalPaidUsd.toFixed(2)} USD)
                                </span>
                                <span className="text-[#6a6a64]">
                                  Sorted newest first
                                </span>
                              </div>
                              {m.payments.length === 0 ? (
                                <div className="text-[11px] text-[#6a6a64]">
                                  No payments recorded for this store yet.
                                </div>
                              ) : (
                                <table className="w-full text-left text-[11px]">
                                  <thead className="border-b border-[#ebe9e1] text-[10px] uppercase text-[#6a6a64]">
                                    <tr>
                                      <th className="py-1 pr-3">Payment Date</th>
                                      <th className="py-1 px-3">Type</th>
                                      <th className="py-1 px-3">Method</th>
                                      <th className="py-1 px-3">Reference</th>
                                      <th className="py-1 px-3">Status</th>
                                      <th className="py-1 pl-3 text-right">
                                        Amount (USD)
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#f5f5f2]">
                                    {m.payments.map((p) => (
                                      <tr key={p.id}>
                                        <td className="py-1.5 pr-3 font-mono font-bold">
                                          {p.payment_date}
                                        </td>
                                        <td className="py-1.5 px-3">
                                          {p.payment_type}
                                        </td>
                                        <td className="py-1.5 px-3 text-[#4a4943]">
                                          {p.payment_method}
                                        </td>
                                        <td className="py-1.5 px-3 font-mono text-[#6a6a64]">
                                          {p.reference}
                                        </td>
                                        <td className="py-1.5 px-3">
                                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-900">
                                            {p.status}
                                          </span>
                                        </td>
                                        <td className="py-1.5 pl-3 text-right font-bold text-[#1b1b19]">
                                          ${p.amount_usd.toFixed(2)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: CATALOG PRODUCTS & SKU MANAGEMENT */}
      {activeTab === "CATALOG_SKUS" && (
        <div className="space-y-6">
          {/* Section A: Catalog Products (Add, Set SKU / Aliases, Edit, Remove) */}
          <div className="space-y-3 rounded-sm border border-[#dcd9ce] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ebe9e1] pb-3">
              <div>
                <h2 className="text-base font-bold text-[#1b1b19]">
                  Catalog Products &amp; Design SKUs ({products.length})
                </h2>
                <p className="text-[11px] text-[#6a6a64]">
                  Add or remove catalog products, assign primary Design SKUs
                  (matched cleanly in orders/CSV/Etsy sync), and configure SKU
                  aliases.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingProduct(null);
                  setManageProductOpen(true);
                }}
                className="rounded bg-[#84e12e] px-3.5 py-2 text-xs font-bold text-[#1b1b19] hover:bg-[#74cc24]"
              >
                + Add New Product
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={productTypeFilter}
                onChange={(e) => setProductTypeFilter(e.target.value)}
                className="rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5 font-semibold"
              >
                <option value="ALL">All Types ({products.length})</option>
                <option value="WALL_MURAL">WALL_MURAL</option>
                <option value="SEAMLESS_ROLL">SEAMLESS_ROLL</option>
                <option value="WOOD_SIGN">WOOD_SIGN</option>
                <option value="STICKER">STICKER</option>
                <option value="POSTER">POSTER</option>
              </select>
              <input
                type="search"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Search product title, SKU, aliases, or slug..."
                className="flex-1 min-w-[220px] rounded border border-[#dcd9ce] px-3 py-1.5"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#dcd9ce] bg-[#f5f5f2] text-[10px] uppercase tracking-wider text-[#6a6a64]">
                  <tr>
                    <th className="p-2.5">Product</th>
                    <th className="p-2.5">Type &amp; Default Size</th>
                    <th className="p-2.5">Design SKU &amp; Aliases</th>
                    <th className="p-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ebe9e1]">
                  {filteredProducts.map((prod) => {
                    const isInlineSku = inlineSkuProdId === prod.id;
                    const aliasesCsv = parseAliasesCsv(prod.sku_aliases);
                    return (
                      <tr key={prod.id} className="hover:bg-[#faf9f6]">
                        <td className="p-2.5">
                          <div className="flex items-center gap-2.5">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={prod.preview_url}
                              alt={prod.title}
                              className="h-10 w-10 shrink-0 rounded border border-[#dcd9ce] object-cover bg-white"
                            />
                            <div className="min-w-0">
                              <div className="font-bold text-[#1b1b19]">
                                {prod.title}
                              </div>
                              <div className="font-mono text-[10px] text-[#6a6a64]">
                                {prod.slug}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="p-2.5">
                          <span className="rounded bg-[#ebe9e1] px-1.5 py-0.5 text-[10px] font-bold text-[#1b1b19]">
                            {prod.product_type}
                          </span>
                          <div className="mt-1 text-[11px] text-[#4a4943]">
                            {prod.default_w_in}&quot;W &times;{" "}
                            {prod.default_h_in}&quot;H (Ratio:{" "}
                            {prod.aspect_ratio})
                          </div>
                        </td>
                        <td className="p-2.5">
                          {isInlineSku ? (
                            <div className="space-y-1.5 max-w-sm">
                              <input
                                type="text"
                                value={inlineSkuVal}
                                onChange={(e) =>
                                  setInlineSkuVal(e.target.value)
                                }
                                placeholder="Primary SKU (e.g. PF-MURAL-BAROQUE)"
                                className="w-full rounded border border-[#232a1c] px-2 py-1 font-mono text-[11px] font-bold"
                                autoFocus
                              />
                              <input
                                type="text"
                                value={inlineAliasesVal}
                                onChange={(e) =>
                                  setInlineAliasesVal(e.target.value)
                                }
                                placeholder="Aliases comma separated (e.g. ETSY-01, LP-BAROQUE)"
                                className="w-full rounded border border-[#dcd9ce] px-2 py-1 font-mono text-[10px]"
                              />
                              <div className="flex gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleSaveInlineSku(prod)}
                                  className="rounded bg-[#232a1c] px-2.5 py-0.5 text-[10px] font-bold text-white"
                                >
                                  Save SKU
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setInlineSkuProdId(null)}
                                  className="rounded border border-[#dcd9ce] px-2 py-0.5 text-[10px]"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-0.5">
                              <div className="font-mono font-bold text-[#1b1b19]">
                                {prod.sku || "(none)"}
                              </div>
                              {aliasesCsv && (
                                <div className="font-mono text-[10px] text-[#6a6a64]">
                                  Aliases: {aliasesCsv}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="p-2.5 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setInlineSkuProdId(prod.id);
                              setInlineSkuVal(prod.sku || "");
                              setInlineAliasesVal(aliasesCsv);
                            }}
                            className="rounded border border-[#dcd9ce] bg-white px-2.5 py-1 text-[10px] font-bold text-[#1b1b19] hover:bg-[#ebe9e1]"
                          >
                            Edit SKU
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProduct(prod);
                              setManageProductOpen(true);
                            }}
                            className="rounded bg-[#232a1c] px-2.5 py-1 text-[10px] font-bold text-white"
                          >
                            Edit Full
                          </button>
                          {confirmDeleteProdId === prod.id ? (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleRemoveProduct(prod)}
                                className="rounded bg-red-700 px-2.5 py-1 text-[10px] font-bold text-white"
                              >
                                Confirm Remove
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteProdId(null)}
                                className="rounded border border-[#dcd9ce] px-2 py-1 text-[10px]"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteProdId(prod.id)}
                              className="rounded border border-red-200 bg-red-50 px-2.5 py-1 text-[10px] font-bold text-red-800 hover:bg-red-100"
                            >
                              Remove
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section B: Base Variant SKUs & 4-Tier Pricing */}
          <VariantsCatalogPanel products={products} />
        </div>
      )}

      {/* TAB 2: STORE SALES BREAKDOWN (WHICH STORE SOLD WHICH PRODUCT) */}
      {activeTab === "STORE_SALES" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[#dcd9ce] bg-white p-4 text-xs">
            <div>
              <h2 className="text-sm font-bold text-[#1b1b19]">
                Per-Store Product Sales &amp; Volume Breakdown
              </h2>
              <p className="text-[11px] text-[#6a6a64]">
                Inspect exactly how many units and revenue each connected
                merchant store generated per product.
              </p>
            </div>
            <select
              value={selectedStoreFilter}
              onChange={(e) => setSelectedStoreFilter(e.target.value)}
              className="rounded border border-[#dcd9ce] bg-white px-3 py-1.5 font-semibold"
            >
              <option value="ALL">All Stores ({salesBreakdown.length})</option>
              {salesBreakdown.map((s) => (
                <option key={s.merchantId} value={s.merchantId}>
                  {s.shopName} (${s.totalOrderRevenueUsd.toFixed(2)})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-4">
            {filteredSales.map((store) => {
              const maxProdRev = Math.max(
                1,
                ...store.products.map((p) => p.revenueUsd)
              );
              return (
                <div
                  key={store.merchantId}
                  className="rounded-sm border border-[#dcd9ce] bg-white p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ebe9e1] pb-2.5">
                    <div>
                      <h3 className="text-sm font-extrabold text-[#1b1b19]">
                        {store.shopName}
                      </h3>
                      <div className="text-[11px] text-[#6a6a64]">
                        {store.totalOrders} orders &middot;{" "}
                        {store.totalUnitsSold} units sold
                      </div>
                    </div>
                    <div className="text-base font-extrabold text-emerald-800">
                      ${store.totalOrderRevenueUsd.toFixed(2)} Revenue
                    </div>
                  </div>

                  {store.products.length === 0 ? (
                    <div className="text-xs text-[#6a6a64]">
                      No orders fulfilled for this store yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#ebe9e1] text-[10px] uppercase text-[#6a6a64]">
                          <tr>
                            <th className="py-1.5 pr-3">Product</th>
                            <th className="py-1.5 px-3">Category</th>
                            <th className="py-1.5 px-3 text-right">
                              Units Sold
                            </th>
                            <th className="py-1.5 px-3 text-right">Orders</th>
                            <th className="py-1.5 px-3 w-40">Share</th>
                            <th className="py-1.5 pl-3 text-right">
                              Revenue (USD)
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#f5f5f2]">
                          {store.products.map((p) => (
                            <tr key={`${store.merchantId}-${p.productId}-${p.itemTitle}`}>
                              <td className="py-2 pr-3 font-semibold text-[#1b1b19]">
                                {p.itemTitle}
                              </td>
                              <td className="py-2 px-3 text-[11px] text-[#6a6a64]">
                                {p.productType}
                              </td>
                              <td className="py-2 px-3 text-right font-bold">
                                {p.unitsSold}
                              </td>
                              <td className="py-2 px-3 text-right">
                                {p.ordersCount}
                              </td>
                              <td className="py-2 px-3">
                                <div className="h-2 w-full rounded-full bg-[#ebe9e1] overflow-hidden">
                                  <div
                                    className="h-full bg-[#84e12e]"
                                    style={{
                                      width: `${Math.max(
                                        4,
                                        (p.revenueUsd / maxProdRev) * 100
                                      )}%`,
                                    }}
                                  />
                                </div>
                              </td>
                              <td className="py-2 pl-3 text-right font-bold text-[#1b1b19]">
                                ${p.revenueUsd.toFixed(2)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: AI TOOL CREDIT PRICING & WALLETS */}
      {activeTab === "AI_CREDITS" && (
        <div className="space-y-6">
          <div className="rounded-sm border border-[#dcd9ce] bg-white p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#1b1b19]">
              AI Tool Credit Pricing Matrix
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#ebe9e1] text-[10px] uppercase text-[#6a6a64]">
                  <tr>
                    <th className="py-2 pr-3">AI Tool</th>
                    <th className="py-2 px-3">Credits / Run</th>
                    <th className="py-2 px-3">USD / Credit</th>
                    <th className="py-2 px-3">Cost / Run</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 pl-3 text-right">Save</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f5f5f2]">
                  {aiTools.map((tool, idx) => (
                    <tr key={tool.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-bold text-[#1b1b19]">
                          {tool.name}
                        </div>
                        <div className="text-[11px] text-[#6a6a64]">
                          {tool.description} ({tool.tool_key})
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="number"
                          min={1}
                          max={1000}
                          value={tool.credits_per_run}
                          onChange={(e) => {
                            const next = [...aiTools];
                            next[idx] = {
                              ...tool,
                              credits_per_run: parseInt(e.target.value, 10) || 1,
                            };
                            setAiTools(next);
                          }}
                          className="w-20 rounded border border-[#dcd9ce] px-2 py-1 font-bold"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          value={tool.usd_per_credit}
                          onChange={(e) => {
                            const next = [...aiTools];
                            next[idx] = {
                              ...tool,
                              usd_per_credit: parseFloat(e.target.value) || 0,
                            };
                            setAiTools(next);
                          }}
                          className="w-20 rounded border border-[#dcd9ce] px-2 py-1 font-bold"
                        />
                      </td>
                      <td className="py-2.5 px-3 font-bold text-emerald-800">
                        ${(tool.credits_per_run * tool.usd_per_credit).toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3">
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
                          <input
                            type="checkbox"
                            checked={tool.enabled === 1}
                            onChange={(e) => {
                              const next = [...aiTools];
                              next[idx] = {
                                ...tool,
                                enabled: e.target.checked ? 1 : 0,
                              };
                              setAiTools(next);
                            }}
                          />
                          Enabled
                        </label>
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleSaveToolPricing(tool)}
                          className="rounded bg-[#232a1c] px-3 py-1 text-[11px] font-bold text-white"
                        >
                          Save
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={handleAdjustCredits}
              className="rounded-sm border border-[#dcd9ce] bg-white p-5 space-y-3 text-xs"
            >
              <h3 className="text-sm font-bold text-[#1b1b19]">
                Top Up / Adjust Store Credit Wallet
              </h3>
              <div>
                <label className="font-bold">Merchant Store</label>
                <select
                  value={topupMerchantId}
                  onChange={(e) => setTopupMerchantId(e.target.value)}
                  className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5"
                >
                  {merchants.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.shop_name} (Bal: {m.ai_credits_balance} cr ·{" "}
                      {m.account_status})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold">Credits Delta (+ / -)</label>
                  <input
                    type="number"
                    required
                    value={topupDelta}
                    onChange={(e) => setTopupDelta(e.target.value)}
                    className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 font-bold"
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="flex items-center gap-1.5 font-semibold">
                    <input
                      type="checkbox"
                      checked={topupRecordPayment}
                      onChange={(e) => setTopupRecordPayment(e.target.checked)}
                    />
                    Log USD payment invoice
                  </label>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded bg-[#232a1c] px-4 py-2 text-xs font-bold text-white"
                >
                  Apply Credit Adjustment
                </button>
                <select
                  value={simToolKey}
                  onChange={(e) => setSimToolKey(e.target.value)}
                  className="rounded border border-[#dcd9ce] bg-white px-2 py-1.5 text-[11px]"
                >
                  {aiTools.map((t) => (
                    <option key={t.tool_key} value={t.tool_key}>
                      {t.name} (-{t.credits_per_run} cr)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy || !topupMerchantId}
                  onClick={() => handleSimulateAiTool(topupMerchantId)}
                  className="rounded bg-[#84e12e] px-3 py-2 text-xs font-bold text-[#1b1b19]"
                >
                  Simulate AI Run
                </button>
              </div>
            </form>

            <div className="rounded-sm border border-[#dcd9ce] bg-white p-5 space-y-3 text-xs">
              <h3 className="text-sm font-bold text-[#1b1b19]">
                Recent AI Credit Ledger ({creditLedger.length})
              </h3>
              <div className="max-h-60 overflow-y-auto divide-y divide-[#f5f5f2]">
                {creditLedger.length === 0 ? (
                  <div className="text-[#6a6a64] py-4">
                    No AI credit transactions recorded yet.
                  </div>
                ) : (
                  creditLedger.map((entry) => {
                    const m = merchants.find((x) => x.id === entry.merchant_id);
                    return (
                      <div
                        key={entry.id}
                        className="py-2 flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="font-bold text-[#1b1b19]">
                            {m?.shop_name || entry.merchant_id} &middot;{" "}
                            <span className="font-mono text-[11px]">
                              {entry.tool_key}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#6a6a64]">
                            {entry.note}
                          </div>
                        </div>
                        <div className="text-right">
                          <span
                            className={`font-mono font-bold ${
                              entry.credits_delta >= 0
                                ? "text-emerald-800"
                                : "text-red-700"
                            }`}
                          >
                            {entry.credits_delta >= 0
                              ? `+${entry.credits_delta}`
                              : entry.credits_delta}{" "}
                            cr
                          </span>
                          <div className="text-[10px] text-[#6a6a64]">
                            ${entry.amount_usd.toFixed(2)}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: EMAIL AUTOMATION & OUTBOX */}
      {activeTab === "EMAILS" && emailSettings && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={handleSaveEmailSettings}
              className="rounded-sm border border-[#dcd9ce] bg-white p-5 space-y-3 text-xs"
            >
              <h2 className="text-sm font-bold text-[#1b1b19] border-b border-[#ebe9e1] pb-2">
                Automated Email Infrastructure &amp; Billing Policy
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold">Delivery Provider</label>
                  <select
                    value={emailSettings.provider}
                    onChange={(e) =>
                      setEmailSettings({
                        ...emailSettings,
                        provider: e.target.value as
                          | "LOCAL_OUTBOX"
                          | "RESEND"
                          | "WEBHOOK",
                      })
                    }
                    className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5 font-semibold"
                  >
                    <option value="LOCAL_OUTBOX">
                      Local Outbox Log (Default)
                    </option>
                    <option value="RESEND">Resend Transactional API</option>
                    <option value="WEBHOOK">Custom HTTPS Webhook</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold">Grace Period (Days)</label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={emailSettings.auto_suspend_grace_days}
                    onChange={(e) =>
                      setEmailSettings({
                        ...emailSettings,
                        auto_suspend_grace_days:
                          parseInt(e.target.value, 10) || 5,
                      })
                    }
                    className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 font-bold"
                  />
                </div>
                <div>
                  <label className="font-bold">Sender Name</label>
                  <input
                    type="text"
                    value={emailSettings.from_name}
                    onChange={(e) =>
                      setEmailSettings({
                        ...emailSettings,
                        from_name: e.target.value,
                      })
                    }
                    className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="font-bold">Sender Email</label>
                  <input
                    type="email"
                    value={emailSettings.from_email}
                    onChange={(e) =>
                      setEmailSettings({
                        ...emailSettings,
                        from_email: e.target.value,
                      })
                    }
                    className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="font-bold">
                    Resend API Key{" "}
                    {emailSettings.resendConfigured && (
                      <span className="text-emerald-700">(Saved)</span>
                    )}
                  </label>
                  <input
                    type="password"
                    value={emailSettings.resend_api_key}
                    onChange={(e) =>
                      setEmailSettings({
                        ...emailSettings,
                        resend_api_key: e.target.value,
                      })
                    }
                    placeholder="re_..."
                    className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label className="font-bold">
                    Low AI Credit Alert Threshold
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={emailSettings.low_credit_threshold}
                    onChange={(e) =>
                      setEmailSettings({
                        ...emailSettings,
                        low_credit_threshold: parseInt(e.target.value, 10) || 0,
                      })
                    }
                    className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 font-bold"
                  />
                </div>
              </div>
              {emailSettings.provider === "WEBHOOK" && (
                <div>
                  <label className="font-bold">
                    External HTTPS Mail Webhook URL
                  </label>
                  <input
                    type="url"
                    value={emailSettings.webhook_url}
                    onChange={(e) =>
                      setEmailSettings({
                        ...emailSettings,
                        webhook_url: e.target.value,
                      })
                    }
                    placeholder="https://hooks.example.com/podfinch-mail"
                    className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 font-mono"
                  />
                </div>
              )}
              <label className="flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={emailSettings.auto_email_enabled}
                  onChange={(e) =>
                    setEmailSettings({
                      ...emailSettings,
                      auto_email_enabled: e.target.checked,
                    })
                  }
                />
                Automatically queue &amp; send reminder, suspension, payment,
                and low-credit emails
              </label>
              <button
                type="submit"
                disabled={busy}
                className="rounded bg-[#232a1c] px-4 py-2 text-xs font-bold text-white"
              >
                Save Email Infrastructure Settings
              </button>
            </form>

            {/* Template Editor & Quick Test */}
            <div className="rounded-sm border border-[#dcd9ce] bg-white p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-[#ebe9e1] pb-2">
                <h2 className="text-sm font-bold text-[#1b1b19]">
                  Email Templates &amp; Manual Dispatch
                </h2>
                <select
                  value={editingTplKey}
                  onChange={(e) => setEditingTplKey(e.target.value)}
                  className="rounded border border-[#dcd9ce] bg-white px-2.5 py-1 font-mono text-[11px]"
                >
                  {emailTemplates.map((t) => (
                    <option key={t.template_key} value={t.template_key}>
                      {t.template_key}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold">Subject</label>
                <input
                  type="text"
                  value={tplSubject}
                  onChange={(e) => setTplSubject(e.target.value)}
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 font-semibold"
                />
              </div>
              <div>
                <label className="font-bold">
                  Body (Supports &#123;&#123;shop_name&#125;&#125;,
                  &#123;&#123;owner_name&#125;&#125;,
                  &#123;&#123;days_overdue&#125;&#125;,
                  &#123;&#123;monthly_fee_usd&#125;&#125;)
                </label>
                <textarea
                  rows={5}
                  value={tplBody}
                  onChange={(e) => setTplBody(e.target.value)}
                  className="mt-1 w-full rounded border border-[#dcd9ce] p-2.5 font-mono text-[11px]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={testEmailMerchantId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setTestEmailMerchantId(id);
                    const found = merchants.find((x) => x.id === id);
                    if (found) setTestEmailTo(found.owner_email);
                  }}
                  className="rounded border border-[#dcd9ce] bg-white px-2 py-1.5"
                >
                  {merchants.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.shop_name}
                    </option>
                  ))}
                </select>
                <input
                  type="email"
                  value={testEmailTo}
                  onChange={(e) => setTestEmailTo(e.target.value)}
                  placeholder="Recipient email..."
                  className="rounded border border-[#dcd9ce] px-2.5 py-1.5"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSaveTemplate(false)}
                  className="rounded border border-[#dcd9ce] bg-white px-3 py-1.5 font-bold hover:bg-[#ebe9e1]"
                >
                  Save Template
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSaveTemplate(true)}
                  className="rounded bg-[#84e12e] px-3 py-1.5 font-bold text-[#1b1b19] hover:bg-[#74cc24]"
                >
                  Save &amp; Send Test Email
                </button>
              </div>
            </div>
          </div>

          {/* Email Outbox Delivery Log */}
          <div className="rounded-sm border border-[#dcd9ce] bg-white p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-[#1b1b19]">
              Automated Email Delivery Log ({emailLogs.length})
            </h3>
            {emailLogs.length === 0 ? (
              <div className="text-[#6a6a64]">
                No emails logged yet. Click &quot;Run 5-Day Auto-Suspend &amp;
                Email Sweep&quot; or &quot;Send Test Email&quot;.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#ebe9e1] text-[10px] uppercase text-[#6a6a64]">
                    <tr>
                      <th className="py-1.5 pr-3">Time</th>
                      <th className="py-1.5 px-3">Recipient</th>
                      <th className="py-1.5 px-3">Template</th>
                      <th className="py-1.5 px-3">Mode / Status</th>
                      <th className="py-1.5 pl-3">Subject</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f5f5f2]">
                    {emailLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2 pr-3 font-mono text-[10px] text-[#6a6a64] whitespace-nowrap">
                          {new Date(log.created_at * 1000).toLocaleString(
                            "en-US"
                          )}
                        </td>
                        <td className="py-2 px-3 font-medium">
                          {log.recipient_email}
                        </td>
                        <td className="py-2 px-3 font-mono text-[10px]">
                          {log.template_key}
                        </td>
                        <td className="py-2 px-3">
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-900">
                            {log.delivery_mode} &middot; {log.status}
                          </span>
                        </td>
                        <td className="py-2 pl-3 text-[#1b1b19]">
                          {log.subject}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: ACCOUNT LIFECYCLE, CLOSURE & PERMANENT DELETION */}
      {activeTab === "LIFECYCLE" && (
        <div className="rounded-sm border border-[#dcd9ce] bg-white p-5 space-y-4 text-xs">
          <div>
            <h2 className="text-sm font-bold text-[#1b1b19]">
              Account Suspension, Closure &amp; Permanent Deletion
            </h2>
            <p className="text-[11px] text-[#6a6a64]">
              Closing an account preserves audit invoices and notifies the owner;
              Permanent Deletion wipes the store, payments ledger, and credit
              history after exact store-name verification.
            </p>
          </div>

          <div className="space-y-3">
            {merchants.map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded border border-[#dcd9ce] bg-[#faf9f6] p-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-extrabold text-[#1b1b19]">
                      {m.shop_name}
                    </span>
                    <span className="rounded bg-stone-200 px-2 py-0.5 text-[10px] font-bold">
                      {m.account_status}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#6a6a64]">
                    Owner: {m.owner_name} ({m.owner_email}) &middot; Paid Total:
                    ${m.totalPaidUsd.toFixed(2)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {m.account_status !== "ACTIVE" && (
                    <button
                      type="button"
                      onClick={() =>
                        runMerchantAction(
                          { action: "reactivate_account", merchantId: m.id },
                          `Reactivated ${m.shop_name}.`
                        )
                      }
                      className="rounded bg-[#232a1c] px-3 py-1.5 text-[11px] font-bold text-white"
                    >
                      Reactivate Account
                    </button>
                  )}
                  {m.account_status !== "CLOSED" && (
                    <button
                      type="button"
                      onClick={() =>
                        runMerchantAction(
                          { action: "close_account", merchantId: m.id },
                          `Closed ${m.shop_name} and notified owner.`
                        )
                      }
                      className="rounded border border-amber-400 bg-amber-50 px-3 py-1.5 text-[11px] font-bold text-amber-950"
                    >
                      Close Account (Soft)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteTarget(m);
                      setDeleteConfirmInput("");
                    }}
                    className="rounded bg-red-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-red-800"
                  >
                    Permanently Delete...
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ADD MERCHANT STORE MODAL */}
      {addStoreOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleCreateStore}
            className="w-full max-w-md rounded-lg border border-[#dcd9ce] bg-white p-6 space-y-3 text-xs shadow-xl"
          >
            <h3 className="text-base font-bold text-[#1b1b19]">
              Add Merchant Store Account
            </h3>
            <div>
              <label className="font-bold">Store Name *</label>
              <input
                type="text"
                required
                value={newShopName}
                onChange={(e) => setNewShopName(e.target.value)}
                placeholder="e.g., SunsetMuralsCo"
                className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-bold">Owner Name *</label>
                <input
                  type="text"
                  required
                  value={newOwnerName}
                  onChange={(e) => setNewOwnerName(e.target.value)}
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="font-bold">Owner Email *</label>
                <input
                  type="email"
                  required
                  value={newOwnerEmail}
                  onChange={(e) => setNewOwnerEmail(e.target.value)}
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-bold">Merchant Tier</label>
                <select
                  value={newTier}
                  onChange={(e) => setNewTier(e.target.value as MerchantTier)}
                  className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5"
                >
                  <option value="BRONZE">BRONZE</option>
                  <option value="SILVER">SILVER</option>
                  <option value="GOLD">GOLD</option>
                  <option value="PLATINUM">PLATINUM</option>
                </select>
              </div>
              <div>
                <label className="font-bold">Monthly Fee ($ USD)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={newMonthlyFee}
                  onChange={(e) => setNewMonthlyFee(e.target.value)}
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="font-bold">Grace Period (Days)</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={newGraceDays}
                  onChange={(e) => setNewGraceDays(e.target.value)}
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="font-bold">Starting AI Credits</label>
                <input
                  type="number"
                  min={0}
                  value={newInitialCredits}
                  onChange={(e) => setNewInitialCredits(e.target.value)}
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
                />
              </div>
            </div>
            <div>
              <label className="font-bold">
                Initial Overdue Days (0 = Active &amp; Paid)
              </label>
              <input
                type="number"
                min={0}
                max={90}
                value={newOverdueDays}
                onChange={(e) => setNewOverdueDays(e.target.value)}
                className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddStoreOpen(false)}
                className="rounded border border-[#dcd9ce] px-4 py-2 font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded bg-[#232a1c] px-4 py-2 font-bold text-white"
              >
                Create Store
              </button>
            </div>
          </form>
        </div>
      )}

      {/* RECORD PAYMENT MODAL */}
      {paymentModalMerchant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleRecordPayment}
            className="w-full max-w-md rounded-lg border border-[#dcd9ce] bg-white p-6 space-y-3 text-xs shadow-xl"
          >
            <h3 className="text-base font-bold text-[#1b1b19]">
              Record Payment — {paymentModalMerchant.shop_name}
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-bold">Amount ($ USD)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5 font-bold"
                />
              </div>
              <div>
                <label className="font-bold">Payment Date</label>
                <input
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="font-bold">Payment Type</label>
                <select
                  value={payType}
                  onChange={(e) =>
                    setPayType(
                      e.target.value as
                        | "SUBSCRIPTION"
                        | "ORDER_FULFILLMENT"
                        | "AI_CREDITS"
                        | "ADJUSTMENT"
                    )
                  }
                  className="mt-1 w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5"
                >
                  <option value="SUBSCRIPTION">SUBSCRIPTION</option>
                  <option value="ORDER_FULFILLMENT">ORDER_FULFILLMENT</option>
                  <option value="AI_CREDITS">AI_CREDITS</option>
                  <option value="ADJUSTMENT">ADJUSTMENT</option>
                </select>
              </div>
              <div>
                <label className="font-bold">Method</label>
                <input
                  type="text"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
                />
              </div>
            </div>
            <div>
              <label className="font-bold">Reference / Invoice #</label>
              <input
                type="text"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="INV-2026-..."
                className="mt-1 w-full rounded border border-[#dcd9ce] px-2.5 py-1.5"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPaymentModalMerchant(null)}
                className="rounded border border-[#dcd9ce] px-4 py-2 font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded bg-[#84e12e] px-4 py-2 font-bold text-[#1b1b19]"
              >
                Confirm Payment &amp; Activate
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PERMANENT ACCOUNT DELETION CONFIRMATION MODAL */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-lg border border-red-300 bg-white p-6 space-y-4 text-xs shadow-xl">
            <h3 className="text-base font-extrabold text-red-900">
              Permanently Delete &ldquo;{deleteTarget.shop_name}&rdquo;?
            </h3>
            <p className="text-[#4a4943]">
              This action permanently deletes the merchant account, all payment
              history records, AI credit ledger entries, and email logs. Type{" "}
              <strong className="font-mono text-[#1b1b19]">
                {deleteTarget.shop_name}
              </strong>{" "}
              to confirm.
            </p>
            <input
              type="text"
              value={deleteConfirmInput}
              onChange={(e) => setDeleteConfirmInput(e.target.value)}
              placeholder={`Type ${deleteTarget.shop_name}`}
              className="w-full rounded border border-red-300 px-3 py-2 font-mono font-bold"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded border border-[#dcd9ce] px-4 py-2 font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || deleteConfirmInput.trim() !== deleteTarget.shop_name}
                onClick={async () => {
                  const res = await runMerchantAction(
                    {
                      action: "delete_account",
                      merchantId: deleteTarget.id,
                      confirmShopName: deleteConfirmInput.trim(),
                    },
                    `Permanently deleted "${deleteTarget.shop_name}".`
                  );
                  if (res) setDeleteTarget(null);
                }}
                className="rounded bg-red-700 px-4 py-2 font-bold text-white disabled:opacity-50"
              >
                Confirm Permanent Delete
              </button>
            </div>
          </div>
        </div>
      )}

      <ProductManageModal
        open={manageProductOpen}
        product={editingProduct}
        onClose={() => setManageProductOpen(false)}
        onSaved={(nextProducts) => setProducts(nextProducts)}
      />
    </div>
  );
}
