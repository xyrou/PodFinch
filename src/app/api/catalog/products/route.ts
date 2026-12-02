import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import {
  createProduct,
  deleteProduct,
  getProductByIdOrSlug,
  getProducts,
  updateProduct,
  type ProductRecord,
} from "@/lib/db";
import type { ProductType } from "@/lib/pricing";
import {
  enforceApiSecurity,
  safeErrorMessage,
  sanitizeIdentifier,
  validateUploadedFile,
} from "@/lib/security";

const execFileAsync = promisify(execFile);

const ALLOWED_TYPES: ProductType[] = [
  "WALL_MURAL",
  "SEAMLESS_ROLL",
  "WOOD_SIGN",
  "STICKER",
  "POSTER",
];

function slugify(input: string): string {
  const s = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return s || `product-${Date.now().toString().slice(-5)}`;
}

async function generateThumbnail(
  sourcePath: string,
  outJpgPath: string
): Promise<{ aspectRatio?: number }> {
  const tmpDir = path.join(process.cwd(), "data", "outputs", ".tmp");
  fs.mkdirSync(tmpDir, { recursive: true });
  const payloadFile = path.join(tmpDir, `thumb-${Date.now()}.json`);
  fs.writeFileSync(
    payloadFile,
    JSON.stringify({
      mode: "thumbnail",
      source_path: sourcePath,
      out_jpg_path: outJpgPath,
    }),
    "utf-8"
  );
  try {
    const scriptPath = path.join(
      process.cwd(),
      "scripts",
      "production_engine.py"
    );
    const { stdout } = await execFileAsync(
      "python",
      [scriptPath, "--payload", payloadFile, "--out-dir", tmpDir, "--mode", "thumbnail"],
      { encoding: "utf-8", maxBuffer: 10 * 1024 * 1024 }
    );
    const parsed = JSON.parse(stdout.trim()) as { aspect_ratio?: number };
    return { aspectRatio: parsed.aspect_ratio };
  } finally {
    try {
      if (fs.existsSync(payloadFile)) fs.unlinkSync(payloadFile);
    } catch {
      // ignore temp cleanup failure
    }
  }
}

export async function POST(req: Request) {
  const denied = enforceApiSecurity(req);
  if (denied) return denied;
  try {
    const formData = await req.formData();
    const idRaw = String(formData.get("id") ?? "").trim();
    const title = String(formData.get("title") ?? "").trim();
    const subtitle = String(formData.get("subtitle") ?? "").trim();
    const productTypeRaw = String(
      formData.get("product_type") ?? "WALL_MURAL"
    ).trim() as ProductType;
    const productType: ProductType = ALLOWED_TYPES.includes(productTypeRaw)
      ? productTypeRaw
      : "WALL_MURAL";

    if (!title) {
      return NextResponse.json(
        { ok: false, error: "Product title is required." },
        { status: 400 }
      );
    }

    const defaultW = Math.max(
      2,
      Number(formData.get("default_w_in") || 90) || 90
    );
    const defaultH = Math.max(
      2,
      Number(formData.get("default_h_in") || 64) || 64
    );
    const repeatIn =
      productType === "SEAMLESS_ROLL"
        ? Math.max(1, Number(formData.get("repeat_in") || 24) || 24)
        : 0;
    const rawAspect = Number(formData.get("aspect_ratio") || 0);
    let aspectRatio =
      rawAspect > 0
        ? Number(rawAspect.toFixed(3))
        : Number((defaultW / Math.max(defaultH, 1)).toFixed(3));

    const tagsRaw = String(formData.get("tags") ?? "").trim();
    const tagsArr = tagsRaw
      ? tagsRaw
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean)
      : [];
    const tagsJson = JSON.stringify(tagsArr);

    const rawSkuField = String(formData.get("sku") ?? "").trim();
    const skuRaw = rawSkuField
      ? sanitizeIdentifier(rawSkuField, 48).toUpperCase()
      : "";
    const skuAliasesRaw = String(formData.get("sku_aliases") ?? "").trim();
    const skuAliasesArr = skuAliasesRaw
      ? skuAliasesRaw
          .split(",")
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
      : [];
    const skuAliasesJson = JSON.stringify(skuAliasesArr);

    const masterFile = formData.get("masterFile");
    const previewFile = formData.get("previewFile");

    const ts = Date.now();
    const baseSlug = slugify(title);
    const mastersCustomDir = path.join(process.cwd(), "data", "masters", "custom");
    const catalogPublicDir = path.join(process.cwd(), "public", "catalog");
    fs.mkdirSync(mastersCustomDir, { recursive: true });
    fs.mkdirSync(catalogPublicDir, { recursive: true });

    const existing = idRaw ? getProductByIdOrSlug(idRaw) : undefined;
    if (idRaw && !existing) {
      return NextResponse.json(
        { ok: false, error: `Product not found: ${idRaw}` },
        { status: 404 }
      );
    }

    let masterPath = existing?.master_path ?? "";
    let previewUrl = existing?.preview_url ?? "";

    if (masterFile instanceof File && masterFile.size > 0) {
      const checkedMaster = await validateUploadedFile(
        masterFile,
        "print_master"
      );
      if (!checkedMaster.ok) {
        return NextResponse.json(
          { ok: false, error: checkedMaster.error },
          { status: 400 }
        );
      }
      const safeFile = `${baseSlug}-${ts}${checkedMaster.ext}`;
      const savedMaster = path.join(mastersCustomDir, safeFile);
      fs.writeFileSync(savedMaster, checkedMaster.buffer);
      masterPath = savedMaster.replace(/\\/g, "/");
    }

    if (previewFile instanceof File && previewFile.size > 0) {
      const checkedPrev = await validateUploadedFile(previewFile, "preview");
      if (!checkedPrev.ok) {
        return NextResponse.json(
          { ok: false, error: checkedPrev.error },
          { status: 400 }
        );
      }
      const prevName = `${baseSlug}-${ts}${checkedPrev.ext}`;
      const savedPrev = path.join(catalogPublicDir, prevName);
      fs.writeFileSync(savedPrev, checkedPrev.buffer);
      previewUrl = `/catalog/${prevName}`;
    } else if (masterFile instanceof File && masterFile.size > 0 && masterPath) {
      const thumbName = `${baseSlug}-${ts}.jpg`;
      const outThumbPath = path.join(catalogPublicDir, thumbName);
      const thumbMeta = await generateThumbnail(masterPath, outThumbPath);
      previewUrl = `/catalog/${thumbName}`;
      if (!rawAspect && thumbMeta.aspectRatio) {
        aspectRatio = thumbMeta.aspectRatio;
      }
    }

    if (!existing) {
      if (!masterPath) {
        const cwd = process.cwd().replace(/\\/g, "/");
        masterPath =
          productType === "WOOD_SIGN" || productType === "STICKER"
            ? `${cwd}/data/masters/wood/wood-cars-marley.png`
            : productType === "SEAMLESS_ROLL"
              ? `${cwd}/data/masters/wallpaper/seamless-branch.tif`
              : `${cwd}/data/masters/wallpaper/mural-italian-baroque.tif`;
      }
      if (!previewUrl) {
        previewUrl =
          productType === "WOOD_SIGN" || productType === "STICKER"
            ? "/catalog/wood-cars-marley.jpg"
            : productType === "SEAMLESS_ROLL"
              ? "/catalog/seamless-branch.jpg"
              : "/catalog/mural-italian-baroque.jpg";
      }

      const uniqueSlug = getProductByIdOrSlug(baseSlug)
        ? `${baseSlug}-${String(ts).slice(-4)}`
        : baseSlug;
      const newProd: ProductRecord = {
        id: `prod-${uniqueSlug}`,
        slug: uniqueSlug,
        title,
        subtitle:
          subtitle || `${productType.replace(/_/g, " ")} · Custom Sizing`,
        product_type: productType,
        preview_url: previewUrl,
        master_path: masterPath,
        repeat_in: repeatIn,
        aspect_ratio: aspectRatio,
        default_w_in: defaultW,
        default_h_in: defaultH,
        tags: tagsJson,
        ai_disclosure: 1,
        sku: skuRaw || undefined,
        sku_aliases: skuAliasesJson,
        created_at: Math.floor(ts / 1000),
      };
      const created = createProduct(newProd);
      return NextResponse.json({
        ok: true,
        product: created,
        products: getProducts(),
      });
    }

    const updated = updateProduct(existing.id, {
      title,
      subtitle: subtitle || existing.subtitle,
      product_type: productType,
      preview_url: previewUrl,
      master_path: masterPath,
      repeat_in: repeatIn,
      aspect_ratio: aspectRatio,
      default_w_in: defaultW,
      default_h_in: defaultH,
      tags: tagsJson,
      sku: skuRaw || existing.sku,
      sku_aliases: formData.has("sku_aliases")
        ? skuAliasesJson
        : existing.sku_aliases,
    });

    return NextResponse.json({
      ok: true,
      product: updated,
      products: getProducts(),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "Failed to save product.") },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  const denied = enforceApiSecurity(req);
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const id = url.searchParams.get("id")?.trim();
    if (!id) {
      return NextResponse.json(
        { ok: false, error: "Product id is required." },
        { status: 400 }
      );
    }

    const ok = deleteProduct(id);
    if (!ok) {
      return NextResponse.json(
        { ok: false, error: `Product not found: ${id}` },
        { status: 404 }
      );
    }

    return NextResponse.json({
      ok: true,
      products: getProducts(),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "Failed to delete product.") },
      { status: 500 }
    );
  }
}
