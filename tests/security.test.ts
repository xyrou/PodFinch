import { describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {
  assertPathWithinDir,
  createAdminSessionToken,
  decryptSecret,
  encryptSecret,
  sanitizeHeaderFilename,
  sanitizeIdentifier,
  sanitizeNextRedirect,
  validateUploadedFile,
  verifyAdminSessionToken,
} from "../src/lib/security";

describe("Security primitives & hardening checks", () => {
  it("encrypts and decrypts secrets symmetrically with AES-256-GCM", () => {
    process.env.PODFINCH_ENCRYPTION_KEY = "unit-test-encryption-seed-value";
    const plain = "sk_test_51PodFinchSecretValue";
    const enc = encryptSecret(plain);
    assert.ok(enc.startsWith("enc:v1:"));
    assert.notEqual(enc, plain);
    assert.equal(decryptSecret(enc), plain);
    assert.equal(decryptSecret("enc:v1:00:00:00"), "");
  });

  it("sanitizes identifiers against path traversal and special chars", () => {
    assert.equal(sanitizeIdentifier("../etc/passwd"), "_etc_passwd");
    assert.equal(sanitizeIdentifier("ORD-123_abc"), "ORD-123_abc");
    assert.ok(sanitizeIdentifier("   ").startsWith("_") || sanitizeIdentifier("").startsWith("ID_"));
  });

  it("prevents open redirects in sanitizeNextRedirect", () => {
    assert.equal(sanitizeNextRedirect("//evil.com"), "/");
    assert.equal(sanitizeNextRedirect("/\\evil.com"), "/");
    assert.equal(sanitizeNextRedirect("https://evil.com/phish"), "/");
    assert.equal(sanitizeNextRedirect("/orders\r\nSet-Cookie: a=1"), "/");
    assert.equal(sanitizeNextRedirect(null), "/");
    assert.equal(sanitizeNextRedirect("/orders?tab=action"), "/orders?tab=action");
  });

  it("constrains paths inside baseDir via assertPathWithinDir", () => {
    const base = path.resolve(process.cwd(), "data", "outputs");
    const safe = assertPathWithinDir(base, path.join(base, "sample.pdf"));
    assert.ok(safe !== null);
    const escape = assertPathWithinDir(
      base,
      path.join(base, "..", "..", "package.json")
    );
    assert.equal(escape, null);
  });

  it("validates upload magic bytes and rejects HTML/SVG spoofing", async () => {
    const validPng = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
    ]);
    const okRes = await validateUploadedFile(
      new File([validPng], "sticker.png", { type: "image/png" }),
      "print_master"
    );
    assert.equal(okRes.ok, true);

    const fakePng = new TextEncoder().encode("<html><script>alert(1)</script>");
    const spoofRes = await validateUploadedFile(
      new File([fakePng], "spoof.png", { type: "image/png" }),
      "print_master"
    );
    assert.equal(spoofRes.ok, false);

    const svgRes = await validateUploadedFile(
      new File([fakePng], "xss.svg", { type: "image/svg+xml" }),
      "print_master"
    );
    assert.equal(svgRes.ok, false);
  });

  it("signs and verifies HMAC admin session tokens", () => {
    const secret = "podfinch-admin-test-secret";
    const token = createAdminSessionToken(secret, 3600);
    assert.equal(verifyAdminSessionToken(token, secret), true);
    assert.equal(verifyAdminSessionToken(token, "wrong-secret"), false);
    assert.equal(verifyAdminSessionToken(`${token}a`, secret), false);
    assert.equal(
      verifyAdminSessionToken(
        "1000000.0000000000000000000000000000000000000000000000000000000000000000",
        secret
      ),
      false
    );
  });

  it("strips header injection and path traversal characters from Content-Disposition filenames", () => {
    const clean = sanitizeHeaderFilename('../../evil\r\nContent-Type: text/html".zip');
    assert.ok(!clean.includes("\r"));
    assert.ok(!clean.includes("\n"));
    assert.ok(!clean.includes('"'));
    assert.ok(!clean.includes(".."));
  });
});
