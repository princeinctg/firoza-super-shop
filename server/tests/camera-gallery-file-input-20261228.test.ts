import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

// King 2026-12-28 16:33 phone evidence (Admin app): "Gallery khule,
// camera khule na" + Images (0) + "Photo was not added"; paste worked.
// Paste File lives in JS memory; picker File is backed by the Android
// WebView chooser content URI and can die when the input is cleared.
// Fix contract, Admin + Operator both:
//  - file bytes copied into memory BEFORE input value is cleared
//  - readable pic attaches to Images even if compress/upload fails
//  - failure message carries the real reason
//  - native single-image chooser offers Camera + Gallery even when the
//    WebView reports capture disabled; empty camera file never wins
//    over a gallery pick.
const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

describe("camera/gallery file-input fix 2026-12-28", () => {
  for (const panel of ["admin", "operator"]) {
    it(`${panel}: copy-before-clear, attach-first, real error`, () => {
      const page = read(`${panel}/src/app/products/page.tsx`);
      expect(page).toContain("copyInputFiles");
      expect(page).toContain("await f.arrayBuffer()");
      // both inputs copy first, clear after
      expect(page).toContain(
        "const f = await copyInputFiles(Array.from(e.target.files || [])); e.target.value = \"\"; onGalleryFiles(f);");
      expect(page).toContain(
        "const f = await copyInputFiles(Array.from(e.target.files || [])); e.target.value = \"\"; onFiles(f);");
      // attach-first fallback + reason in message
      expect(page).toContain("Attach-first");
      expect(page).toContain("Photo was not added${why");
      // camera input stays single capture, gallery stays multiple
      expect(page).toContain('id="firoza-ai-camera-input"');
      expect(page).toContain('capture="environment"');
      expect(page).toContain('id="firoza-gallery-input"');
      expect(page).toMatch(/firoza-gallery-input"[^>]*multiple/);
    });
  }
  for (const [app, pkg] of [["admin-mobile", "admin"], ["operator-mobile", "operator"]] as const) {
    it(`${app}: camera+gallery chooser, empty camera file guard`, () => {
      const java = read(`${app}/native/src/com/firoza/supershop/${pkg}/MainActivity.java`);
      expect(java).toContain("params.isCaptureEnabled()");
      expect(java).toContain("EXTRA_INITIAL_INTENTS");
      expect(java).toContain("Camera / Gallery");
      expect(java).toContain("cameraWrote");
      expect(java).toContain("cf.length() > 0");
      expect(java).toContain(`com.firoza.supershop.${pkg}.fileprovider`);
      const manifest = read(`${app}/native/AndroidManifest.xml`);
      expect(manifest).toContain("android.permission.CAMERA");
      const sh = read(`${app}/native/build-apk.sh`);
      expect(sh).toContain("--version-name 3.11");
    });
  }
});
