import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/AppShell";
import { ToastProvider } from "@/components/ToastProvider";

export const metadata: Metadata = {
  title: "PodFinch — Wallpaper, Wood Wall Decor, Sticker & Poster POD Platform",
  description:
    "Custom 23-inch multiple wallpaper calculator, Stripe storefront, PodFinch / KayraPrints Order Receipt + TIFF/CutContour generator, and GoShippo UPS fulfillment.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#f5f5f2] text-[#1b1b19] antialiased">
        <ToastProvider>
          <AppShell>{children}</AppShell>
        </ToastProvider>
      </body>
    </html>
  );
}
