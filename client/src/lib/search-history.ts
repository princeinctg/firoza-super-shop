// King 2026-12-29: recent search history — latest 10 unique, persisted in
// localStorage so it survives refresh and app restart. Bangla + English.
export const SEARCH_HISTORY_KEY = "firoza-search-history";
export const SEARCH_HISTORY_MAX = 10;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
function store(s?: Store): Store | null {
  if (s) return s;
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; }
}
const norm = (q: string) => q.trim().replace(/\s+/g, " ");

export function loadSearchHistory(s?: Store): string[] {
  try {
    const raw = store(s)?.getItem(SEARCH_HISTORY_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(arr)) return [];
    const seen = new Set<string>(); const out: string[] = [];
    for (const x of arr) {
      if (typeof x !== "string") continue;
      const q = norm(x); const k = q.toLowerCase();
      if (!q || seen.has(k)) continue;
      seen.add(k); out.push(q);
      if (out.length >= SEARCH_HISTORY_MAX) break;
    }
    return out;
  } catch { return []; }
}
function save(list: string[], s?: Store): string[] {
  try { store(s)?.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list)); } catch {}
  return list;
}
export function addSearchHistory(query: string, s?: Store): string[] {
  const q = norm(query || "");
  if (!q) return loadSearchHistory(s);
  const rest = loadSearchHistory(s).filter(x => x.toLowerCase() !== q.toLowerCase());
  return save([q, ...rest].slice(0, SEARCH_HISTORY_MAX), s);
}
export function removeSearchHistory(query: string, s?: Store): string[] {
  const k = norm(query || "").toLowerCase();
  return save(loadSearchHistory(s).filter(x => x.toLowerCase() !== k), s);
}
export function clearSearchHistory(s?: Store): string[] {
  try { store(s)?.removeItem(SEARCH_HISTORY_KEY); } catch {}
  return [];
}
export function searchResultsUrl(query: string): string {
  return "/search?q=" + encodeURIComponent(norm(query || ""));
}
