// Operator push masking (audit 2026-12-24): operator devices must never
// receive a customer's full mobile/email in a push payload. Admin and
// the customer themselves keep the full text.
export function maskPiiText(text: string): string {
  return String(text || "")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (m) => {
      const [local, domain] = m.split("@");
      return `${local.slice(0, local.length <= 2 ? 1 : 2)}****@${domain}`;
    })
    .replace(/(?:\+?880|0)1[3-9]\d{8}/g, (m) => {
      const d = m.replace(/\D/g, "");
      const local = d.startsWith("880") ? "0" + d.slice(3) : d;
      return `${local.slice(0, 3)}****${local.slice(-3)}`;
    });
}
export const maskPayloadForOperator = <T extends { title?: string; body?: string }>(p: T): T => ({
  ...p,
  title: p.title ? maskPiiText(p.title) : p.title,
  body: p.body ? maskPiiText(p.body) : p.body,
});
