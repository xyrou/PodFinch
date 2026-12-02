"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Navbar } from "@/components/Navbar";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const isStandalone =
    pathname.startsWith("/shop") || pathname.startsWith("/login");

  if (isStandalone) {
    return <>{children}</>;
  }

  return (
    <>
      {/* Compact Operational Status Strip */}
      <div className="bg-[#1f261b] text-stone-200 text-[11px] py-1.5 px-4 md:px-6 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 truncate">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-lime-400" />
          <span className="truncate">
            PodFinch Fulfillment &middot; Houston, TX 77096 &middot; HP Latex
            Certified &middot; 23&quot; Panel &amp; CutContour Ready
          </span>
        </div>
        <Link
          href="/settings"
          className="shrink-0 font-semibold text-lime-200 hover:text-white transition"
        >
          Integrations &amp; Pricing &rarr;
        </Link>
      </div>

      {/* Main Two-Column App Shell */}
      <div className="flex flex-col md:flex-row min-h-[calc(100vh-30px)]">
        <Navbar />
        <main className="flex-1 min-w-0 bg-[#f5f5f2] p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-[1260px]">{children}</div>
        </main>
      </div>
    </>
  );
}
