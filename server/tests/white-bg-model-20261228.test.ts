import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import {
  compositeWhite, whiteCornerScore, enhanceProductPixels, cleanAlpha, decodeImage,
} from "../src/white-bg-model";

// King 2026-12-28: "Bg white kore na kno??" Phone ISNet route silently
// failed (54MB WebView download). Server RMBG model route replaces it:
// original pixels, commercial enhancement, pure white + soft shadow,
// corner-verify, per-route reasons in UI.
describe("server white-bg model", () => {
  it("composite: pure white corners, product full-scale, shadow stays off corners", () => {
    const w = 100, h = 140;
    const data = new Uint8ClampedArray(w * h * 4);
    const alpha = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inside = x >= 30 && x < 70 && y >= 20 && y < 120;
      data[i] = inside ? 180 : 90; data[i + 1] = inside ? 30 : 80;
      data[i + 2] = inside ? 40 : 70; data[i + 3] = 255;
      alpha[y * w + x] = inside ? 1 : 0;
    }
    const out = compositeWhite({ width: w, height: h, data }, alpha, 1600);
    expect(out.width).toBe(1600); expect(out.height).toBe(1600);
    const v = whiteCornerScore(out);
    expect(v.score).toBeGreaterThanOrEqual(0.95);
    expect(v.min).toBeGreaterThanOrEqual(0.8);
    // centre is product-coloured, corner pure white
    const c = (800 * 1600 + 800) * 4;
    expect(out.data[c]).toBeGreaterThan(120);
    expect(out.data[0]).toBe(255); expect(out.data[1]).toBe(255); expect(out.data[2]).toBe(255);
  });

  it("cleanAlpha drops stray islands, keeps product", () => {
    const w = 100, h = 100;
    const alpha = new Float32Array(w * h);
    for (let y = 20; y < 80; y++) for (let x = 30; x < 70; x++) alpha[y * w + x] = 1;
    alpha[5 * w + 5] = 1; alpha[5 * w + 6] = 1; // rubber-band speck
    const cleaned = cleanAlpha(alpha, w, h);
    expect(cleaned[5 * w + 5]).toBe(0);
    expect(cleaned[50 * w + 50]).toBe(1);
  });

  it("enhancement is conservative: no oversaturation blowout", () => {
    const w = 10, h = 10;
    const data = new Uint8ClampedArray(w * h * 4);
    const alpha = new Float32Array(w * h).fill(1);
    for (let p = 0; p < w * h; p++) {
      data[p * 4] = 200; data[p * 4 + 1] = 60; data[p * 4 + 2] = 50; data[p * 4 + 3] = 255;
    }
    const out = enhanceProductPixels({ width: w, height: h, data }, alpha);
    expect(out.data[0]).toBeGreaterThan(170);
    expect(out.data[0]).toBeLessThanOrEqual(255);
    expect(out.data[1]).toBeLessThan(110); // red stays red, not neon
  });

  it("decode rejects webp/garbage honestly", () => {
    expect(decodeImage("data:image/webp;base64,AAAA")).toBeNull();
    expect(decodeImage("nope")).toBeNull();
  });

  it("route wiring: model first, Gemini fallback, warm endpoint, reasons", () => {
    const app = fs.readFileSync(path.join(__dirname, "../src/app.ts"), "utf8");
    expect(app).toContain('"/api/admin/product-image/warm"');
    expect(app).toContain("whiteBgWithModel(req.body?.dataUrl)");
    expect(app).toContain("reasons.push(model.reason)");
    for (const panel of ["admin", "operator"]) {
      const cam = fs.readFileSync(path.join(__dirname, `../../${panel}/src/lib/ai-camera.ts`), "utf8");
      expect(cam).not.toContain("imglyWhiteBg");
      expect(cam).toContain("toJpegForServer");
      expect(cam).toContain("karon:");
      const page = fs.readFileSync(path.join(__dirname, `../../${panel}/src/app/products/page.tsx`), "utf8");
      expect(page).toContain("provider: d?.provider");
    }
  });
});
