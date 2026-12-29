// King 2026-12-29: search-bar camera diye barcode/QR scan.
// Pure helpers: scanned raw text -> product code candidate.
export function extractProductCode(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  // QR often holds a product URL: .../product/<slug-or-id>
  const urlMatch = s.match(/\/product\/([^/?#\s]+)/i);
  if (urlMatch) return decodeURIComponent(urlMatch[1]);
  // QR/URL with ?code= ?barcode= ?sku=
  const param = s.match(/[?&](?:code|barcode|sku)=([^&#\s]+)/i);
  if (param) return decodeURIComponent(param[1]);
  if (/^https?:\/\//i.test(s)) return ""; // unrelated URL, not a product code
  // Plain barcode: drop spaces/hyphens scanners sometimes add.
  // Alphanumeric SKU: keep hyphens (e.g. FZ-ABC123) — server lookup
  // tries both the raw and stripped forms.
  return (/[A-Za-z]/.test(s) ? s.replace(/\s+/g, "") : s.replace(/[\s-]+/g, "")).slice(0, 80);
}
export function codeKind(raw: string): "qr" | "barcode" | "unknown" {
  const s = String(raw || "").trim();
  if (!s) return "unknown";
  if (/^https?:\/\//i.test(s) || /\/product\//i.test(s)) return "qr";
  if (/^[0-9]{8,14}$/.test(s.replace(/[\s-]+/g, ""))) return "barcode";
  return "unknown";
}
