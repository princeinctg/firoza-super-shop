// Recognizable payment brand badges (inline SVG wordmarks in brand colours,
// no external image dependency so they always load).
export function PaymentLogo({ method, height = 34 }: { method: string; height?: number }) {
  const wrap = (bg: string, children: React.ReactNode, w = 92) => (
    <svg width={w} height={height} viewBox={`0 0 ${w} 34`} role="img" aria-label={method} className="shrink-0">
      <rect width={w} height="34" rx="8" fill={bg} />{children}
    </svg>
  );
  const txt = (s: string, fill = "#fff", size = 15, x = 46, italic = false, weight = 900) => (
    <text x={x} y="22" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize={size}
      fontWeight={weight} fontStyle={italic ? "italic" : "normal"} fill={fill}>{s}</text>
  );
  switch (method) {
    case "bKash": return wrap("#E2136E", <>{txt("bKash", "#fff", 17)}<path d="M14 8 q6-5 10 0 q-5 1-6 6 q-1-5-4-6z" fill="#fff" opacity=".9"/></>);
    case "Nagad": return wrap("#F6921E", <>{txt("নগদ", "#fff", 16, 34)}<text x="66" y="22" textAnchor="middle" fontFamily="Arial" fontSize="12" fontWeight="800" fill="#fff">Nagad</text></>);
    case "Rocket": return wrap("#8C3494", <>{txt("Rocket", "#fff", 15, 50)}<path d="M13 24 l7-14 l3 9 l-6 2z" fill="#FFD200"/></>);
    case "Upay": return wrap("#FFD200", <>{txt("upay", "#0057A8", 17, 50)}<circle cx="18" cy="17" r="8" fill="#0057A8"/><text x="18" y="21" textAnchor="middle" fontFamily="Arial" fontSize="11" fontWeight="900" fill="#FFD200">u</text></>);
    case "OKWallet": return wrap("#00A651", <>{txt("OK", "#fff", 17, 30)}<text x="64" y="22" textAnchor="middle" fontFamily="Arial" fontSize="12" fontWeight="800" fill="#fff">Wallet</text></>);
    case "Visa": return wrap("#1A1F71", txt("VISA", "#fff", 18, 46, true));
    case "Mastercard": return wrap("#111", <><circle cx="34" cy="17" r="11" fill="#EB001B"/><circle cx="52" cy="17" r="11" fill="#F79E1B" fillOpacity=".9"/><text x="78" y="21" textAnchor="middle" fontFamily="Arial" fontSize="8" fontWeight="700" fill="#fff">MC</text></>);
    case "BanglaQR": return wrap("#006A4E", <><rect x="10" y="7" width="20" height="20" rx="3" fill="#fff"/><path d="M13 10h6v6h-6zM23 10h4v4h-4zM13 20h4v4h-4zM21 18h6v6h-6z" fill="#111"/>{txt("Bangla QR", "#fff", 12, 62)}</>);
    case "Bank": return wrap("#0B3D91", <><path d="M14 24h18M16 24v-8M22 24v-8M28 24v-8M12 14l11-7 11 7z" stroke="#fff" strokeWidth="2.4" fill="none"/>{txt("Bank", "#fff", 14, 62)}</>);
    default: return wrap("#16A34A", <><rect x="9" y="9" width="26" height="16" rx="3" fill="#BBF7D0"/><circle cx="22" cy="17" r="5" fill="#16A34A"/><text x="22" y="20" textAnchor="middle" fontFamily="Arial" fontSize="9" fontWeight="900" fill="#fff">৳</text>{txt("COD", "#fff", 14, 62)}</>);
  }
}
