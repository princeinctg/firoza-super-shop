import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { extractProductCode } from "../../client/src/lib/code-scan";

// Audit reproducible-bugs batch (tomorrow deploy, no push yet):
// voice continuous stop, operator headers, version drift, search
// pagination, checkout email autocomplete, scanner SKU/second entry,
// voice modal dialog behaviour.
const read = (p: string) => readFileSync(join(__dirname, p), "utf8");

describe("1+8 VoiceOrder continuous stop + modal", () => {
  const vo = read("../../client/src/components/VoiceOrder.tsx");
  it("continuous listening processes the transcript on stop, once", () => {
    expect(vo).toContain("pendingStopRef.current = true");
    expect(vo).toContain("processOnStop()");
    expect(vo).toContain("transcriptRef.current = live");
    expect(vo).toContain("if (processedRef.current) return");
    expect(vo).toContain("sessionContinuousRef.current");
    // non-continuous final still processes immediately
    expect(vo).toContain("last.isFinal && !sessionContinuousRef.current");
  });
  it("modal: Escape/focus/scroll-lock via useDialog, backdrop close, SVG icons", () => {
    expect(vo).toContain("useDialog(open, closeModal, dialogRef)");
    expect(vo).toContain("e.target === e.currentTarget");
    expect(vo).toContain("data-dialog-initial");
    expect(vo).toContain("<Mic size={22}");
    expect(vo).toContain("<CircleCheck size={22}");
    expect(vo).not.toContain("🎙️");
    expect(vo).not.toContain("✅");
  });
});

describe("2 Operator security headers parity with Admin", () => {
  it("same CSP + hardening headers in operator and admin configs", () => {
    const admin = read("../../admin/next.config.mjs");
    const operator = read("../../operator/next.config.mjs");
    for (const h of [
      "Content-Security-Policy", "X-Content-Type-Options",
      "X-Frame-Options", "Referrer-Policy", "Permissions-Policy",
      "frame-ancestors 'none'", "object-src 'none'",
    ]) {
      expect(admin).toContain(h);
      expect(operator).toContain(h);
    }
    const csp = (s: string) => s.match(/Content-Security-Policy", value: "([^"]+)"/)?.[1];
    expect(csp(operator)).toBe(csp(admin));
  });
});

describe("3 Version drift: Admin/Operator 3.11, Customer 3.3", () => {
  it("website footer + APK section + structured data labels", () => {
    const ui = read("../../client/src/components/ui.tsx");
    expect(ui.match(/v3\.11 · 2\.8MB/g)?.length).toBe(2); // Admin + Operator footer
    expect(ui).not.toContain("v3.6");
    expect(ui).not.toContain("v3.10");
    const apk = read("../../client/src/components/ApkInstallSection.tsx");
    expect(apk.match(/\(v3\.3, 2\.8MB\)/g)?.length).toBe(2);
    expect(apk).not.toContain("v3.0");
    expect(apk).not.toContain("v3.2");
    expect(read("../../client/src/app/layout.tsx")).toContain('softwareVersion: "3.3"');
  });
  it("native bridge version matches build-apk.sh version-name", () => {
    const cases: [string, string, string][] = [
      ["../../mobile/native/src/com/firoza/supershop/MainActivity.java",
       "../../mobile/native/build-apk.sh", "3.3"],
      ["../../admin-mobile/native/src/com/firoza/supershop/admin/MainActivity.java",
       "../../admin-mobile/native/build-apk.sh", "3.11"],
      ["../../operator-mobile/native/src/com/firoza/supershop/operator/MainActivity.java",
       "../../operator-mobile/native/build-apk.sh", "3.11"],
    ];
    for (const [java, sh, ver] of cases) {
      expect(read(sh)).toContain(`--version-name ${ver}`);
      const src = read(java);
      expect(src).toContain(`APP_VERSION = "${ver}"`);
      expect(src).toContain("getAppVersion() { return APP_VERSION; }");
    }
  });
});

describe("5 Search pagination beyond 48", () => {
  it("search page requests pages and appends with a load-more button", () => {
    const s = read("../../client/src/app/search/page.tsx");
    expect(s).toContain('"&limit=48&sort=rating&page=" + page');
    expect(s).toContain("setTotalPages(d.pagination?.pages");
    expect(s).toContain("page < totalPages");
    expect(s).toContain("setPage(p => p + 1)");
    expect(s).toContain("Load more");
  });
});

describe("6 Checkout email field", () => {
  it("type=email with autocomplete", () => {
    const c = read("../../client/src/app/checkout/page.tsx");
    expect(c).toContain('<input type="email" name="email" autoComplete="email" inputMode="email"');
  });
});

describe("7 Scanner manual alphanumeric SKU + second entry", () => {
  it("all panels: text input, doneRef reset on manual submit", () => {
    for (const panel of ["client", "admin", "operator"]) {
      const sc = read(`../../${panel}/src/components/CodeScanner.tsx`);
      expect(sc).toContain('inputMode="text"');
      expect(sc).not.toContain('inputMode="numeric"');
      expect(sc).toContain("doneRef.current = false;\n        setManual(\"\");\n        finish(code);");
      expect(sc).toContain("barcode / SKU");
    }
  });
  it("alphanumeric SKU keeps hyphens, numeric barcode strips them", () => {
    expect(extractProductCode("FZ-ABC123")).toBe("FZ-ABC123");
    expect(extractProductCode("8901 234-567890")).toBe("8901234567890");
  });
});
