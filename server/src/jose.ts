// jose v6 is ESM-only; load it lazily via ./esm so the CommonJS build
// does not crash with ERR_REQUIRE_ESM on Vercel (see esm.ts).
import { loadEsm } from "./esm";

type Jose = typeof import("jose");

export function loadJose(): Promise<Jose> {
  return loadEsm<Jose>("jose");
}
