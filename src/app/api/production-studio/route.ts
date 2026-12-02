import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { getDb, getOrderById, getOrders, getProducts } from "@/lib/db";
import { calculateWallpaperOrder, type MaterialCode } from "@/lib/pricing";
import { generateProductionPackageForOrder } from "@/lib/production";
import { enforceApiSecurity, safeErrorMessage } from "@/lib/security";

const execFileAsync = promisify(execFile);

const MURAL_STUDIO_ROOT =
  process.env.MURAL_STUDIO_ROOT ||
  "D:\\wallpaper automation\\wallpaper-mural-automation";

function isPortOpen(port: number, host = "127.0.0.1"): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = net.createConnection({ port, host });
    const done = (up: boolean) => {
      sock.destroy();
      resolve(up);
    };
    sock.setTimeout(350);
    sock.on("connect", () => done(true));
    sock.on("error", () => done(false));
    sock.on("timeout", () => done(false));
  });
}

function findBestJobImage(
  jobDir: string,
  jobJson: Record<string, unknown>
): { masterRel: string | null; previewRel: string | null; hasLocalMaster: boolean } {
  const gen = (jobJson.generation ?? {}) as Record<string, unknown>;
  const vars = Array.isArray(gen.variations)
    ? (gen.variations as Record<string, unknown>[])
    : [];
  const selIdx = typeof gen.selectedIndex === "number" ? gen.selectedIndex : 0;

  const candidates: string[] = [];
  const proMaster = jobJson.proMaster as Record<string, unknown> | undefined;
  if (proMaster?.imagePath) candidates.push(String(proMaster.imagePath));
  if (vars[selIdx]?.imagePath) candidates.push(String(vars[selIdx].imagePath));
  for (const v of vars) {
    if (v?.imagePath) candidates.push(String(v.imagePath));
  }
  candidates.push("own/design.png", "final.png", "master.png");

  let masterRel: string | null = null;
  for (const rel of candidates) {
    const full = path.join(jobDir, rel);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      masterRel = rel.replace(/\\/g, "/");
      break;
    }
  }

  // Also check top-level png/tif if not listed
  if (!masterRel && fs.existsSync(jobDir)) {
    for (const entry of fs.readdirSync(jobDir)) {
      if (/\.(png|tif|tiff)$/i.test(entry)) {
        masterRel = entry;
        break;
      }
    }
  }

  // Preview image (prefer thumb for fast UI loading, fall back to master)
  let previewRel: string | null = masterRel;
  const thumbsDir = path.join(jobDir, "thumbs");
  if (fs.existsSync(thumbsDir)) {
    const thumbFile = fs
      .readdirSync(thumbsDir)
      .find((f) => /\.(jpg|jpeg|png|webp)$/i.test(f));
    if (thumbFile) {
      previewRel = `thumbs/${thumbFile}`;
    }
  }

  return {
    masterRel,
    previewRel,
    hasLocalMaster: Boolean(masterRel),
  };
}

export async function GET(req: Request) {
  const denied = enforceApiSecurity(req, {
    requireSameOrigin: false,
    requireAdmin: true,
  });
  if (denied) return denied;
  try {
    const collectionsPath = path.join(MURAL_STUDIO_ROOT, "collections.json");
    const collectionsRaw = fs.existsSync(collectionsPath)
      ? (JSON.parse(fs.readFileSync(collectionsPath, "utf-8")) as Record<
          string,
          { muralType?: string; mode?: string; rooms?: string[]; prefix?: string }
        >)
      : {};

    const collections = Object.entries(collectionsRaw).map(([id, c]) => ({
      id,
      muralType: c.muralType ?? "scene",
      mode: c.mode ?? "mural",
      rooms: c.rooms ?? [],
      prefix: c.prefix ?? "",
      sampleUrl: `/api/production-studio/asset?sample=${encodeURIComponent(id + ".webp")}`,
    }));

    const jobsDir = path.join(MURAL_STUDIO_ROOT, "data", "jobs");
    const jobsList: {
      id: string;
      seedKeyword: string;
      collectionId: string;
      designMode: string;
      primaryRatio: string;
      createdAt: string;
      widthPx: number;
      heightPx: number;
      hasLocalMaster: boolean;
      masterPath: string | null;
      previewUrl: string | null;
      modelLabel: string;
    }[] = [];

    if (fs.existsSync(jobsDir)) {
      const dirs = fs
        .readdirSync(jobsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name);

      for (const dirName of dirs) {
        const jobDir = path.join(jobsDir, dirName);
        const jsonPath = path.join(jobDir, "job.json");
        if (!fs.existsSync(jsonPath)) continue;
        try {
          const j = JSON.parse(fs.readFileSync(jsonPath, "utf-8")) as Record<
            string,
            unknown
          >;
          const { masterRel, previewRel, hasLocalMaster } = findBestJobImage(
            jobDir,
            j
          );
          if (!previewRel && !masterRel) continue;

          const gen = (j.generation ?? {}) as Record<string, unknown>;
          const vars = Array.isArray(gen.variations)
            ? (gen.variations as Record<string, unknown>[])
            : [];
          const firstVar = vars[0] ?? {};

          const rawKeyword = String(j.seedKeyword ?? dirName);
          const cleanKeyword = /[ğüşıöçİĞÜŞÖÇ]/i.test(rawKeyword)
            ? `Recovered Job · ${String(j.collectionId ?? dirName.slice(0, 8))}`
            : rawKeyword;

          jobsList.push({
            id: String(j.id ?? dirName),
            seedKeyword: cleanKeyword,
            collectionId: String(j.collectionId ?? "mural"),
            designMode: String(j.designMode ?? "mural"),
            primaryRatio: String(j.primaryRatio ?? "square"),
            createdAt: String(j.createdAt ?? ""),
            widthPx: Number(firstVar.widthPx ?? 3840),
            heightPx: Number(firstVar.heightPx ?? 2160),
            hasLocalMaster,
            masterPath: masterRel ? path.join(jobDir, masterRel) : null,
            previewUrl: previewRel
              ? `/api/production-studio/asset?jobId=${encodeURIComponent(dirName)}&file=${encodeURIComponent(previewRel)}`
              : null,
            modelLabel: String(firstVar.modelLabel ?? gen.engine ?? "Master"),
          });
        } catch {
          // Skip malformed job.json
        }
      }
    }

    jobsList.sort((a, b) => {
      if (a.hasLocalMaster !== b.hasLocalMaster) {
        return a.hasLocalMaster ? -1 : 1;
      }
      return b.createdAt.localeCompare(a.createdAt);
    });

    const muralServerRunning = await isPortOpen(5185);

    return NextResponse.json({
      ok: true,
      muralStudioRoot: MURAL_STUDIO_ROOT,
      muralServerRunning,
      muralServerUrl: "http://localhost:5185",
      collections,
      jobs: jobsList.slice(0, 36),
      orders: getOrders(),
      catalogProducts: getProducts(),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "Failed to load Production Studio.") },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const denied = enforceApiSecurity(req);
  if (denied) return denied;
  try {
    const body = (await req.json()) as {
      action: "produce_from_job" | "start_mural_server";
      jobId?: string;
      catalogProductId?: string;
      orderId?: string;
      productType?: "WALL_MURAL" | "SEAMLESS_ROLL" | "POSTER";
      widthIn?: number;
      heightIn?: number;
      material?: MaterialCode;
      isSample?: boolean;
      fullRes?: boolean;
    };

    if (body.action === "start_mural_server") {
      const alreadyUp = await isPortOpen(5185);
      if (!alreadyUp && fs.existsSync(MURAL_STUDIO_ROOT)) {
        const child = spawn("cmd.exe", ["/c", "npm run dev -- --port 5185"], {
          cwd: MURAL_STUDIO_ROOT,
          detached: true,
          stdio: "ignore",
          windowsHide: true,
        });
        child.unref();
        for (let i = 0; i < 6; i++) {
          await new Promise((r) => setTimeout(r, 450));
          if (await isPortOpen(5185)) break;
        }
      }
      const running = await isPortOpen(5185);
      return NextResponse.json({
        ok: true,
        running,
        url: "http://localhost:5185",
      });
    }

    if (body.action === "produce_from_job") {
      let masterPath: string | undefined;
      let slug = "studio-custom";

      if (body.jobId) {
        if (!/^[a-zA-Z0-9-]+$/.test(body.jobId)) {
          return NextResponse.json(
            { ok: false, error: "Invalid jobId." },
            { status: 400 }
          );
        }
        const jobDir = path.join(MURAL_STUDIO_ROOT, "data", "jobs", body.jobId);
        const jsonPath = path.join(jobDir, "job.json");
        if (fs.existsSync(jsonPath)) {
          const j = JSON.parse(fs.readFileSync(jsonPath, "utf-8")) as Record<
            string,
            unknown
          >;
          const { masterRel, previewRel } = findBestJobImage(jobDir, j);
          const rel = masterRel ?? previewRel;
          if (rel) {
            masterPath = path.join(jobDir, rel);
          }
          slug = String(j.collectionId ?? "mural").replace(/[^a-z0-9-]/gi, "-");
        }
      } else if (body.catalogProductId) {
        const cat = getProducts().find((p) => p.id === body.catalogProductId);
        if (cat) {
          masterPath = cat.master_path;
          slug = cat.slug;
        }
      }

      if (!masterPath || !fs.existsSync(masterPath)) {
        return NextResponse.json(
          { ok: false, error: "Local master artwork not found for the selected design." },
          { status: 404 }
        );
      }

      // Attached to an existing Order -> update specs & generate full KayraPrints package
      if (body.orderId) {
        const existingOrder = getOrderById(body.orderId);
        if (!existingOrder) {
          return NextResponse.json(
            { ok: false, error: `Order not found: ${body.orderId}` },
            { status: 404 }
          );
        }

        const targetMat = body.material || existingOrder.material;
        const wIn = Number(body.widthIn ?? existingOrder.customer_w_in);
        const hIn = Number(body.heightIn ?? existingOrder.customer_h_in);
        const isSamp = Boolean(body.isSample);

        if (
          existingOrder.product_type === "WALL_MURAL" ||
          existingOrder.product_type === "SEAMLESS_ROLL"
        ) {
          const calc = calculateWallpaperOrder({
            productType: existingOrder.product_type,
            enteredWidthIn: wIn,
            enteredHeightIn: hIn,
            material: targetMat,
            isSample: isSamp,
          });
          getDb()
            .prepare(
              `UPDATE orders
               SET material = ?, is_sample = ?, customer_w_in = ?, customer_h_in = ?,
                   prod_w_in = ?, prod_h_in = ?, rolls_count = ?
               WHERE id = ?`
            )
            .run(
              targetMat,
              isSamp ? 1 : 0,
              calc.enteredWidthIn,
              calc.enteredHeightIn,
              calc.productionWidthIn,
              calc.productionHeightIn,
              calc.rollsRequired,
              existingOrder.id
            );
        }

        const prod = await generateProductionPackageForOrder(existingOrder.id, {
          fullRes: Boolean(body.fullRes),
          customMasterPath: masterPath,
        });

        return NextResponse.json({
          ok: true,
          orderId: existingOrder.id,
          production: prod,
          orders: getOrders(),
        });
      }

      // Standalone production run inside Production Studio
      const studioId = `STUDIO-${Date.now().toString().slice(-6)}`;
      const outDir = path.join(process.cwd(), "data", "outputs");
      fs.mkdirSync(outDir, { recursive: true });

      const pType = body.productType ?? "WALL_MURAL";
      const wIn = Number(body.widthIn ?? 90);
      const hIn = Number(body.heightIn ?? 64);
      const mat = body.material ?? "traditional_nonwoven";
      const isSamp = Boolean(body.isSample);
      const rolls = isSamp ? 1 : Math.max(1, Math.ceil(wIn / 23));
      const prodW = pType === "POSTER" ? wIn : isSamp ? 20 : rolls * 23;
      const prodH = isSamp ? 15 : Math.ceil(hIn);

      const payload = {
        mode: "production",
        order_id: studioId,
        order_number: studioId,
        product_type: pType,
        design_slug: slug,
        master_path: masterPath,
        repeat_in: 24.0,
        is_sample: isSamp,
        width_in: wIn,
        height_in: hIn,
        full_res: Boolean(body.fullRes),
        buyer_name: "Studio Production Spec",
        buyer_email: "",
        shipping_address: "A Professional Print Workshop\nHOUSTON, TX 77096\nUnited States",
        shop_name: "AlpWallStudio",
        item_title: `Studio Production · ${slug}`,
        quantity: 1,
        material: mat,
        size_options_text: `${prodW}"x${prodH}"`,
        stamp_size_text: isSamp ? 'Sample 20"x15"' : `${prodW}"x${prodH}"`,
      };

      const payloadFile = path.join(outDir, `payload-${studioId}.json`);
      fs.writeFileSync(payloadFile, JSON.stringify(payload, null, 2), "utf-8");

      const scriptPath = path.join(
        process.cwd(),
        "scripts",
        "production_engine.py"
      );
      const { stdout } = await execFileAsync(
        "python",
        [scriptPath, "--payload", payloadFile, "--out-dir", outDir],
        { encoding: "utf-8", maxBuffer: 20 * 1024 * 1024 }
      );
      const prod = JSON.parse(stdout.trim());

      return NextResponse.json({
        ok: true,
        studioId,
        production: prod,
        printUrl: `/api/files/${encodeURIComponent(prod.print_file)}?download=1`,
        previewUrl: `/api/files/${encodeURIComponent(prod.preview_file)}`,
        receiptUrl: `/api/files/${encodeURIComponent(prod.receipt_file)}`,
      });
    }

    return NextResponse.json(
      { ok: false, error: "Unknown action." },
      { status: 400 }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "Production Studio action failed.") },
      { status: 500 }
    );
  }
}
