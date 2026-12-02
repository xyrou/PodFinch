"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [actionCount, setActionCount] = useState<number>(0);
  const [totalOrders, setTotalOrders] = useState<number>(0);
  const [shopName, setShopName] = useState<string>("AlpWallStudio");
  const [stripeLive, setStripeLive] = useState<boolean>(false);
  const [shippoLive, setShippoLive] = useState<boolean>(false);
  const [authEnabled, setAuthEnabled] = useState<boolean>(false);

  useEffect(() => {
    setMobileOpen(false);
    let active = true;

    fetch("/api/orders")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.kpis) return;
        setTotalOrders(Number(data.kpis.totalOrders ?? 0));
        setActionCount(
          Number(
            data.kpis.actionRequiredCount ?? data.kpis.totalOrders ?? 0
          )
        );
      })
      .catch(() => {});

    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.integrations) return;
        if (data.integrations.shop_name) {
          setShopName(data.integrations.shop_name);
        }
        setStripeLive(Boolean(data.integrations.secretStatus?.stripe_secret_key));
        setShippoLive(
          Boolean(data.integrations.secretStatus?.goshippo_api_token)
        );
      })
      .catch(() => {});

    fetch("/api/auth")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setAuthEnabled(Boolean(data.authEnabled));
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [pathname]);

  const navLinkClass = (active: boolean) =>
    `group flex items-center justify-between rounded-md px-2.5 py-2 text-[13px] font-medium transition ${
      active
        ? "bg-[#dcd9ce]/90 font-semibold text-[#1b1b19]"
        : "text-[#4a4943] hover:bg-[#e2dfd5] hover:text-[#1b1b19]"
    }`;

  return (
    <aside
      className={`${
        collapsed ? "md:w-16" : "md:w-56"
      } w-full shrink-0 bg-[#ebe9e1] border-b md:border-b-0 md:border-r border-[#dcd9ce] md:min-h-[calc(100vh-30px)] flex flex-col justify-between p-3 transition-all`}
    >
      <div className="space-y-3">
        {/* Brand Row + Mobile Toggle */}
        <div className="flex items-center justify-between px-1 pt-0.5">
          <Link href="/" className="flex items-center gap-2 min-w-0">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[#232a1c] text-[11px] font-extrabold tracking-tight text-lime-300">
              PF
            </span>
            {!collapsed && (
              <span className="truncate text-[18px] font-extrabold tracking-tight text-[#232a1c]">
                PodFinch
              </span>
            )}
          </Link>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="flex md:hidden h-8 items-center gap-1.5 rounded border border-[#dcd9ce] bg-white px-2.5 text-xs font-bold text-[#1b1b19]"
            >
              <span>{mobileOpen ? "Close" : "Menu"}</span>
              {actionCount > 0 && (
                <span className="rounded-full bg-amber-500 px-1.5 py-0.2 text-[10px] font-bold text-white">
                  {actionCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="hidden md:flex h-6 w-6 items-center justify-center rounded border border-[#dcd9ce] bg-[#dfdcd0] text-[11px] font-bold text-[#4a4943] hover:bg-white"
            >
              {collapsed ? ">" : "<"}
            </button>
          </div>
        </div>

        {/* Navigation Content (Collapsible on mobile, always visible on md+) */}
        <div className={`${mobileOpen ? "block" : "hidden"} md:block space-y-3`}>
          {/* Active Store Card */}
          {!collapsed && (
            <Link
              href="/settings"
              className="flex items-center justify-between rounded-md border border-[#dcd9ce] bg-white px-2.5 py-2 shadow-2xs hover:border-[#b9b5a6] transition"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center text-[#232a1c]">
                  <svg
                    className="h-3.5 w-3.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M3 9l2-5h14l2 5" />
                    <path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" />
                    <path d="M5 12v8h14v-8" />
                  </svg>
                </span>
                <span className="truncate text-xs font-semibold text-[#1b1b19]">
                  {shopName}
                </span>
              </div>
              <svg
                className="h-3.5 w-3.5 shrink-0 text-[#6a6a64]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M9 18l6-6-6-6" />
              </svg>
            </Link>
          )}

          {/* Clean Primary Navigation */}
          <nav className="space-y-0.5">
            <Link
              href="/"
              title="Dashboard"
              className={navLinkClass(pathname === "/")}
            >
              <span className="flex items-center gap-2.5">
                <svg
                  className="h-4 w-4 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
                </svg>
                {!collapsed && <span>Dashboard</span>}
              </span>
            </Link>

            <Link
              href="/catalog"
              title="Catalog"
              className={navLinkClass(pathname === "/catalog")}
            >
              <span className="flex items-center gap-2.5">
                <svg
                  className="h-4 w-4 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <rect x="3" y="3" width="7" height="7" rx="1" />
                  <rect x="14" y="3" width="7" height="7" rx="1" />
                  <rect x="3" y="14" width="7" height="7" rx="1" />
                  <rect x="14" y="14" width="7" height="7" rx="1" />
                </svg>
                {!collapsed && <span>Catalog</span>}
              </span>
            </Link>

            <Link
              href="/catalog?tab=my-products"
              title="My Products"
              className={navLinkClass(false)}
            >
              <span className="flex items-center gap-2.5">
                <svg
                  className="h-4 w-4 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                  <circle cx="7" cy="7" r="1.5" />
                </svg>
                {!collapsed && <span>My Products</span>}
              </span>
            </Link>

            <Link
              href="/production"
              title="Production Studio"
              className={navLinkClass(pathname.startsWith("/production"))}
            >
              <span className="flex items-center gap-2.5">
                <svg
                  className="h-4 w-4 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M6 9V2h12v7" />
                  <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                  <rect x="6" y="14" width="12" height="8" />
                </svg>
                {!collapsed && <span>Production Studio</span>}
              </span>
            </Link>

            <Link
              href="/orders"
              title="Orders"
              className={navLinkClass(pathname.startsWith("/orders"))}
            >
              <span className="flex items-center gap-2.5">
                <svg
                  className="h-4 w-4 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
                  <rect x="9" y="3" width="6" height="4" rx="1" />
                  <path d="M9 12h6M9 16h4" />
                </svg>
                {!collapsed && <span>Orders</span>}
              </span>
              {!collapsed && (actionCount > 0 || totalOrders > 0) && (
                <span
                  title={
                    actionCount > 0
                      ? `${actionCount} orders need attention`
                      : `${totalOrders} total orders`
                  }
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white ${
                    actionCount > 0 ? "bg-amber-600" : "bg-[#232a1c]"
                  }`}
                >
                  {actionCount > 0 ? actionCount : totalOrders}
                </span>
              )}
            </Link>

            <Link
              href="/analytics"
              title="Analytics"
              className={navLinkClass(pathname.startsWith("/analytics"))}
            >
              <span className="flex items-center gap-2.5">
                <svg
                  className="h-4 w-4 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M3 3v18h18" />
                  <path d="M7 16v-4M12 16V8M17 16v-7" />
                </svg>
                {!collapsed && <span>Analytics</span>}
              </span>
            </Link>

            <Link
              href="/admin"
              title="Platform Admin"
              className={navLinkClass(pathname.startsWith("/admin"))}
            >
              <span className="flex items-center gap-2.5">
                <svg
                  className="h-4 w-4 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M12 2l7 4v6c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-4z" />
                  <path d="M9 12l2 2 4-4" />
                </svg>
                {!collapsed && <span>Platform Admin</span>}
              </span>
            </Link>

            <Link
              href="/settings"
              title="Settings"
              className={navLinkClass(pathname.startsWith("/settings"))}
            >
              <span className="flex items-center gap-2.5">
                <svg
                  className="h-4 w-4 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
                {!collapsed && <span>Settings</span>}
              </span>
            </Link>

            <Link
              href="/shop"
              target="_blank"
              rel="noopener noreferrer"
              title="Public Storefront"
              className={navLinkClass(false)}
            >
              <span className="flex items-center gap-2.5">
                <svg
                  className="h-4 w-4 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M3 9l1-5h16l1 5" />
                  <path d="M5 9v11h14V9" />
                  <path d="M9 20v-6h6v6" />
                </svg>
                {!collapsed && <span>Storefront &nearr;</span>}
              </span>
            </Link>
          </nav>
        </div>
      </div>

      {/* Bottom Live/Sandbox Connection Status */}
      {!collapsed && (
        <div
          className={`${
            mobileOpen ? "block" : "hidden"
          } md:block mt-6 space-y-2 border-t border-[#dcd9ce] pt-3`}
        >
          <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-[#6a6a64]">
            System Mode
          </div>
          <Link
            href="/settings"
            className="block space-y-1.5 rounded-md border border-[#dcd9ce] bg-white p-2.5 text-[11px] hover:border-[#b9b5a6] transition"
          >
            <div className="flex items-center justify-between">
              <span className="text-[#4a4943] font-medium">Stripe</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                  stripeLive
                    ? "bg-emerald-100 text-emerald-900"
                    : "bg-stone-100 text-[#4a4943]"
                }`}
              >
                {stripeLive ? "Live" : "Sandbox"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#4a4943] font-medium">GoShippo UPS</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                  shippoLive
                    ? "bg-emerald-100 text-emerald-900"
                    : "bg-stone-100 text-[#4a4943]"
                }`}
              >
                {shippoLive ? "Live" : "Sandbox"}
              </span>
            </div>
          </Link>
          {authEnabled && (
            <button
              type="button"
              onClick={async () => {
                await fetch("/api/auth", { method: "DELETE" });
                router.push("/login");
                router.refresh();
              }}
              className="w-full rounded border border-[#dcd9ce] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#4a4943] hover:bg-red-50 hover:border-red-200 hover:text-red-700 transition"
            >
              Sign Out Admin
            </button>
          )}
        </div>
      )}
    </aside>
  );
}
