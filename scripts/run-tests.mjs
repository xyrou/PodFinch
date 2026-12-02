import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const tmpDir = path.join(root, ".tmp-tests");
const tscBin = path.join(root, "node_modules", "typescript", "bin", "tsc");

function runOrThrow(cmd, args) {
  const res = spawnSync(cmd, args, {
    cwd: root,
    stdio: "inherit",
    shell: false,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

try {
  fs.rmSync(tmpDir, { recursive: true, force: true });

  console.log("[1/3] Compiling TypeScript unit tests...");
  runOrThrow(process.execPath, [
    tscBin,
    "--module",
    "commonjs",
    "--moduleResolution",
    "node",
    "--target",
    "es2022",
    "--esModuleInterop",
    "--skipLibCheck",
    "--outDir",
    ".tmp-tests",
    "tests/pricing.test.ts",
    "tests/security.test.ts",
    "tests/skuMatcher.test.ts",
    "tests/platformAdmin.test.ts",
  ]);

  console.log("[2/3] Running Node test suite...");
  runOrThrow(process.execPath, [
    "--test",
    path.join(tmpDir, "tests", "pricing.test.js"),
    path.join(tmpDir, "tests", "security.test.js"),
    path.join(tmpDir, "tests", "skuMatcher.test.js"),
    path.join(tmpDir, "tests", "platformAdmin.test.js"),
  ]);

  console.log("[3/3] Running Python unittest suite...");
  runOrThrow("python", ["-m", "unittest", "discover", "-s", "tests", "-v"]);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
