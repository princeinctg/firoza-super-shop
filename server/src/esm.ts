// Some dependencies (jose v6, web-push v4) are ESM-only, but this server
// compiles to CommonJS (Vercel API). A static import or
// require() of them crashes on Vercel with ERR_REQUIRE_ESM (King's log
// 2026-12-26 23:31, /api/health + /api/products 500). Load them with a real
// dynamic import() instead; the Function constructor stops TypeScript's
// CommonJS transform from rewriting import() back into require().
//
// King 2026-12-28: the bare-specifier Function import failed on Vercel
// (bundled function, no parent module to resolve "web-push" against and
// web-push's own deps were not traced into the bundle), then the plain
// import() fallback compiled to require() and threw ERR_REQUIRE_ESM,
// which surfaced as a raw "System error" Admin notification. Resolve the
// package to an absolute file URL first so Node loads it (and its deps)
// from node_modules, and keep the require() fallback OUT of production:
// it only helps Vitest, and in prod it masks the real error.
import { pathToFileURL } from "node:url";

const nativeImport = new Function(
  "specifier",
  "return import(specifier)",
) as (specifier: string) => Promise<any>;

const cache = new Map<string, Promise<any>>();

function resolveSpecifier(specifier: string): string {
  try {
    // require.resolve is available in the CommonJS build and in tsx/vitest.
    const resolved = require.resolve(specifier);
    return pathToFileURL(resolved).href;
  } catch {
    return specifier;
  }
}

export function loadEsm<T = any>(specifier: string): Promise<T> {
  let hit = cache.get(specifier);
  if (!hit) {
    hit = nativeImport(resolveSpecifier(specifier))
      .catch((firstError) => {
        // Vitest's VM has no dynamic-import callback for Function-built
        // import(); fall back to a plain import() there only. In the
        // compiled CommonJS build that fallback becomes require(), which
        // throws ERR_REQUIRE_ESM and hides the real cause — never in prod.
        if (process.env.VITEST || process.env.NODE_ENV === "test")
          return import(specifier as any);
        throw firstError;
      })
      .catch((e) => {
        cache.delete(specifier);
        throw e;
      });
    cache.set(specifier, hit);
  }
  return hit;
}
