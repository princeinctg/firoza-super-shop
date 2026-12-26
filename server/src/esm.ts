// Some dependencies (jose v6, web-push v4) are ESM-only, but this server
// compiles to CommonJS (Render + Vercel backup API). A static import or
// require() of them crashes on Vercel with ERR_REQUIRE_ESM (King's log
// 2026-12-26 23:31, /api/health + /api/products 500). Load them with a real
// dynamic import() instead; the Function constructor stops TypeScript's
// CommonJS transform from rewriting import() back into require().
const nativeImport = new Function(
  "specifier",
  "return import(specifier)",
) as (specifier: string) => Promise<any>;

const cache = new Map<string, Promise<any>>();

export function loadEsm<T = any>(specifier: string): Promise<T> {
  let hit = cache.get(specifier);
  if (!hit) {
    hit = nativeImport(specifier)
      // Vitest's VM has no dynamic-import callback for Function-built
      // import(); fall back to a plain import() there. In the compiled
      // CommonJS build that fallback becomes require(), but it is only
      // reached if the native import already failed.
      .catch(() => import(specifier as any))
      .catch((e) => {
        cache.delete(specifier);
        throw e;
      });
    cache.set(specifier, hit);
  }
  return hit;
}
