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

// King P10 2026-12-29: AI Camera beshi dorkar — finger fragment + speed.
import { downscaleImage } from "../src/white-bg-model";
describe("P10 finger cleanup + downscale", () => {
  it("finger fragment soru neck diye lege thakle muche jay, product thake", () => {
    const w = 256, h = 256;
    const alpha = new Float32Array(w * h);
    // product box
    for (let y = 60; y < 200; y++) for (let x = 60; x < 160; x++) alpha[y * w + x] = 1;
    // soru neck (2px) + angul fragment box
    for (let y = 120; y < 122; y++) for (let x = 160; x < 190; x++) alpha[y * w + x] = 1;
    for (let y = 100; y < 145; y++) for (let x = 190; x < 256; x++) alpha[y * w + x] = 1; // border theke dhoka angul
    const cleaned = cleanAlpha(alpha, w, h);
    expect(cleaned[130 * w + 110]).toBe(1); // product centre thake
    expect(cleaned[122 * w + 230]).toBe(0); // angul fragment nai
    expect(cleaned[61 * w + 61]).toBe(1); // product corner fire ashe (opening)
  });
  it("soru product (pen) erosion e haray na", () => {
    const w = 100, h = 100;
    const alpha = new Float32Array(w * h);
    for (let y = 10; y < 90; y++) alpha[y * w + 50] = 1;
    const cleaned = cleanAlpha(alpha, w, h);
    expect(cleaned[50 * w + 50]).toBe(1);
  });
  it("downscale 4000px -> 1600, choto pic oporibortito", () => {
    const big = { width: 3000, height: 4000, data: new Uint8ClampedArray(3000 * 4000 * 4).fill(200) };
    const out = downscaleImage(big, 1600);
    expect(Math.max(out.width, out.height)).toBe(1600);
    const small = { width: 800, height: 600, data: new Uint8ClampedArray(800 * 600 * 4) };
    expect(downscaleImage(small, 1600)).toBe(small);
  });
});

// King 2026-12-29 "Tmr moto koro": chat-edit kachakachi enhancement.
describe("muse-like enhancement v2", () => {
  it("holud alo (yellow cast) white-balance e kome, rong palte na", () => {
    const w = 40, h = 40;
    const data = new Uint8ClampedArray(w * h * 4);
    const alpha = new Float32Array(w * h).fill(1);
    for (let p = 0; p < w * h; p++) { // sada label holud alo te + lal ongsho
      const label = p % 2 === 0;
      data[p*4] = label ? 235 : 190; data[p*4+1] = label ? 205 : 55;
      data[p*4+2] = label ? 150 : 45; data[p*4+3] = 255;
    }
    const out = enhanceProductPixels({ width: w, height: h, data }, alpha);
    // label er R-B gap (85 chilo) komeche
    expect(out.data[0] - out.data[2]).toBeLessThan(85);
    expect(out.data[0]).toBeGreaterThan(200); // sada ure jay nai
    // lal ongsho lal-i ache
    expect(out.data[4]).toBeGreaterThan(out.data[5] + 60);
  });
  it("ondhokar dull pic ujjol + vibrant hoy, blowout na", () => {
    const w = 40, h = 40;
    const data = new Uint8ClampedArray(w * h * 4);
    const alpha = new Float32Array(w * h).fill(1);
    for (let p = 0; p < w * h; p++) {
      const v = 30 + (p % 40); // dark gradient
      data[p*4] = v + 18; data[p*4+1] = v; data[p*4+2] = v - 8; data[p*4+3] = 255;
    }
    const before = data[20*4];
    const out = enhanceProductPixels({ width: w, height: h, data }, alpha);
    expect(out.data[20*4]).toBeGreaterThan(before); // ujjol
    expect(out.data[20*4]).toBeLessThan(240); // blowout na
  });
  it("composite sharpen: sada corner pure white thake, halo na", () => {
    const w = 120, h = 120;
    const data = new Uint8ClampedArray(w * h * 4);
    const alpha = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y*w+x)*4, inside = x >= 42 && x < 78 && y >= 18 && y < 102;
      const stripe = inside && (x % 6 < 3); // lekha moto stripe
      data[i] = stripe ? 20 : inside ? 230 : 100;
      data[i+1] = stripe ? 20 : inside ? 225 : 100;
      data[i+2] = stripe ? 20 : inside ? 220 : 100;
      data[i+3] = 255; alpha[y*w+x] = inside ? 1 : 0;
    }
    const out = compositeWhite({ width: w, height: h, data }, alpha, 800);
    expect(out.data[0]).toBe(255); expect(out.data[1]).toBe(255); expect(out.data[2]).toBe(255);
    expect(whiteCornerScore(out).score).toBeGreaterThanOrEqual(0.95);
  });
});
