// King 2026-12-29: Admin/Operator smart camera search — photo upload or
// photo capture shows the product so gm/price can be changed quickly;
// barcode/QR also shows the product. Pure helpers (tested).
export function extractProductCode(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  const urlMatch = s.match(/\/product\/([^/?#\s]+)/i);
  if (urlMatch) return decodeURIComponent(urlMatch[1]);
  const param = s.match(/[?&](?:code|barcode|sku)=([^&#\s]+)/i);
  if (param) return decodeURIComponent(param[1]);
  if (/^https?:\/\//i.test(s)) return ""; // unrelated URL, never a product
  // Alphanumeric SKU keeps hyphens; numeric barcode strips them.
  return (/[A-Za-z]/.test(s) ? s.replace(/\s+/g, "") : s.replace(/[\s-]+/g, "")).slice(0, 80);
}

export interface QuickEditInput { packageSize: string; price: string; physicalStock: string; }

// Validate gm/price/stock quick edit and build the PATCH payload.
// Never sends purchasePrice (operator scope). If the old gm is inside the
// product name ("KitKat 40gm") and gm changes, the name follows so the
// shop never shows a stale gm.
export function quickEditPayload(product: any, input: QuickEditInput):
  { payload?: any; error?: "price" | "stock" | "gm" } {
  const price = Number(input.price);
  if (!Number.isFinite(price) || price <= 0 || price > 10_000_000) return { error: "price" };
  const stock = Number(input.physicalStock);
  if (!Number.isInteger(stock) || stock < 0 || stock > 1_000_000) return { error: "stock" };
  const gm = String(input.packageSize || "").trim().slice(0, 60);
  const payload: any = { price, physicalStock: stock, packageSize: gm };
  const oldGm = String(product?.packageSize || "").trim();
  const name = String(product?.name || "");
  if (gm && oldGm && gm.toLowerCase() !== oldGm.toLowerCase()
      && name.toLowerCase().includes(oldGm.toLowerCase())) {
    const i = name.toLowerCase().indexOf(oldGm.toLowerCase());
    payload.name = (name.slice(0, i) + gm + name.slice(i + oldGm.length)).trim();
  }
  return { payload };
}

// Photo matches: ambiguous when the top two are close — staff must choose,
// never silently pick a possibly-wrong product for a price change.
export function isAmbiguous(results: any[]): boolean {
  if (!Array.isArray(results) || results.length < 2) return false;
  const a = Number(results[0]?.similarity || 0);
  const b = Number(results[1]?.similarity || 0);
  return a - b < 12;
}
