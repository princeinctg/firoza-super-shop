import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const panels = ["client", "guest", "admin", "operator"];

// King: every website must start in light mode. Dark only when the user
// explicitly toggled it (saved firoza-theme=dark); phone/system dark mode
// must never decide the first visit, and there must be no wrong-theme flash
// (boot script runs before first paint in <head>).
describe("default light theme on all panels", () => {
  it("boot script: dark only from explicitly saved choice, never system", () => {
    for (const p of panels) {
      const layout = read(`${p}/src/app/layout.tsx`);
      expect(layout, p).not.toContain("prefers-color-scheme");
      expect(layout, p).toContain("localStorage.getItem('firoza-theme')==='dark'");
      expect(layout, p).toContain("classList.toggle('dark',d)");
      expect(layout, p).toContain("style.colorScheme=d?'dark':'light'");
      // storage blocked/error still falls back to light, not dark
      expect(layout, p).toContain("classList.remove('dark')");
      expect(layout, p).toContain("style.colorScheme='light'");
    }
  });
  it("css color-scheme defaults light, dark only under .dark class", () => {
    for (const p of panels) {
      const css = read(`${p}/src/app/globals.css`);
      expect(css, p).toContain("firoza-default-light");
      expect(css, p).toContain("html { color-scheme: light; }");
      expect(css, p).toContain("html.dark { color-scheme: dark; }");
    }
  });
  it("toggle still saves explicit choice for next visit", () => {
    expect(read("client/src/components/ui.tsx")).toContain('localStorage.setItem("firoza-theme", next ? "dark" : "light")');
    expect(read("guest/src/components/ui.tsx")).toContain('localStorage.setItem("firoza-theme", next ? "dark" : "light")');
    expect(read("admin/src/components/Shell.tsx")).toContain('localStorage.setItem("firoza-theme", next ? "dark" : "light")');
    expect(read("operator/src/components/Shell.tsx")).toContain('localStorage.setItem("firoza-theme", next ? "dark" : "light")');
  });
});
