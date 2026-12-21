export const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
export const taka = (n: number) => "৳" + Number(n || 0).toLocaleString("en-IN");
export async function api(path: string, opts: RequestInit = {}) {
  const t = typeof window !== "undefined" ? localStorage.getItem("firoza-admin-token") : null;
  const r = await fetch(API + path, { cache: "no-store", ...opts, headers: { "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(opts.headers || {}) } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.message || "Request failed");
  return data;
}
