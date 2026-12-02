"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { sanitizeNextRedirect } from "@/lib/redirect";

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextRedirect(searchParams.get("next"));

  const [token, setToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [authEnabled, setAuthEnabled] = useState<boolean | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setAuthEnabled(Boolean(d.authEnabled));
        if (!d.authEnabled || d.authenticated) {
          router.replace(nextPath);
        }
      })
      .catch(() => {});
  }, [nextPath, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Sign in failed.");
      }
      router.replace(nextPath);
    } catch (err) {
      setErrorMsg((err as Error).message);
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f5f5f2] p-4">
      <div className="w-full max-w-md rounded-lg border border-[#dcd9ce] bg-white p-7 shadow-lg space-y-5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded bg-[#232a1c] text-xs font-extrabold text-lime-300">
            PF
          </span>
          <div>
            <h1 className="text-lg font-extrabold text-[#1b1b19]">
              PodFinch Admin Sign In
            </h1>
            <p className="text-xs text-[#6a6a64]">
              Enter your PODFINCH_ADMIN_TOKEN to access workshop operations.
            </p>
          </div>
        </div>

        {authEnabled === false && (
          <div className="rounded border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
            Local Loopback Mode active (no admin token configured).
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-[#1b1b19]">
              Admin Access Token
            </label>
            <input
              type="password"
              required
              autoFocus
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Enter PODFINCH_ADMIN_TOKEN..."
              className="mt-1 w-full rounded border border-[#dcd9ce] px-3 py-2 text-xs font-mono"
            />
          </div>

          {errorMsg && (
            <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-900">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded bg-[#232a1c] py-2.5 text-xs font-bold text-white hover:bg-[#2f3826] disabled:opacity-50"
          >
            {submitting ? "Verifying..." : "Sign In to Dashboard"}
          </button>
        </form>

        <div className="border-t border-[#ebe9e1] pt-3 text-center text-xs text-[#6a6a64]">
          Looking for the public customer catalog?{" "}
          <Link href="/shop" className="font-bold text-[#232a1c] underline">
            Visit Storefront &rarr;
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="py-16 text-center text-sm text-[#6a6a64]">
          Loading sign in...
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
