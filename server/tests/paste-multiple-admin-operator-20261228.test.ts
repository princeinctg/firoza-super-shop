import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

// King 2026-12-28 16:49: "Operator multiple pic jai paste korle
// admin e jai na" + 16:41 rename: button must be just "Upload".
// Contract, Admin + Operator parity:
//  - button label exactly "Upload" / "আপলোড", no "Upload / Gallery"
//    in user-facing text (error/hint say "Upload")
//  - Paste button collects native-bridge pic AND every
//    clipboard.read item (native returns one — never stop there)
//  - paste event merges dt.files + dt.items, deduped
//  - queued pics drain via watchdog even if a batch strands them
const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

describe("paste multiple + Upload rename 2026-12-28", () => {
  for (const panel of ["admin", "operator"]) {
    it(`${panel}: Upload label, multi-paste collect/merge/queue`, () => {
      const page = read(`${panel}/src/app/products/page.tsx`);
      expect(page).toContain('? "Upload" :');
      expect(page).not.toContain("Upload / Gallery · multiple");
      expect(page).toContain("please add it again from Upload");
      expect(page).not.toContain("add it again from Upload / Gallery");
      // paste button: native + clipboard.read, all collected
      expect(page).toContain("collect(await fileFromImageSrc(nativeData))");
      expect(page).toContain("processPastedFiles(collected)");
      // paste event merges files + items
      expect(page).toContain("merge both, dedupe same pic once");
      // queue watchdog + drain recheck
      expect(page).toContain("Watchdog: queued pics must drain");
      expect(page).toContain("pasteQueue.current.splice(0, 8)");
      // multi-select gallery + paste box stay
      expect(page).toMatch(/firoza-gallery-input"[^>]*multiple/);
      expect(page).toContain("data-paste-box");
      expect(page).toContain("Paste photos (multiple OK)");
      // attach-first at any size; paste box identical Admin/Operator
      expect(page).toContain("readable pic must attach at any size");
      expect(page).not.toContain('data-paste-box="1" contentEditable suppressContentEditableWarning role="textbox" tabIndex');
      const cam = read(`${panel}/src/lib/ai-camera.ts`);
      // white-bg chain: local flood -> server RMBG model -> Gemini
      // -> full-scale original; corner-verify before any white claim.
      // Phone-side ISNet removed 2026-12-28 (54MB WebView download
      // silently failed on King's phone).
      expect(cam).toContain("floodFillBgMask");
      expect(cam).not.toContain("imglyWhiteBg");
      expect(cam).toContain("/api/admin/product-image/warm");
      expect(cam).toContain("karon:");
      expect(cam).toContain('kind: "fullscale"');
      expect(cam).toContain("whiteBgPasses(v)");
    });
  }
});
