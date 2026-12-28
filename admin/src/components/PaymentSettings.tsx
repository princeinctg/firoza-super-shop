"use client";
// King 2026-12-28: Payment Method alada option (Menu -> Payment), Settings-e na.
// Same API/data as before: Bangla QR upload + methods on/off. Never auto-Paid.
import { useEffect, useRef, useState } from "react";
import { Upload, Trash2, Save, Banknote, Camera, CreditCard, Landmark, Smartphone } from "lucide-react";
import { Reveal } from "@/components/Shell";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { PaymentLogo } from "@/components/PaymentLogo";
import { optimizedImage } from "@/lib/image";

export default function PaymentSettings() {
  const { lang } = useLang();
  const bn = lang === "bn";
  const L = (b: string, e: string) => (bn ? b : e);
  const [qr, setQr] = useState<any>(null);
  const [preview, setPreview] = useState("");
  const [dataUrl, setDataUrl] = useState("");
  const [instructions, setInstructions] = useState("");
  const [accountName, setAccountName] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [methods, setMethods] = useState<Record<string, boolean>>({});
  const [methodMsg, setMethodMsg] = useState("");
  const [methodBusy, setMethodBusy] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    api("/api/admin/settings/payment-qr").then(d => { setQr(d.data); setInstructions(d.data.instructions || ""); setAccountName(d.data.accountName || ""); }).catch((e: any) => setMsg(e.message));
    api("/api/admin/settings/payment-methods").then(d => setMethods(d.data)).catch(() => {});
  }, []);
  async function toggleMethod(name: string) {
    if (methodBusy) return;
    const next = { ...methods, [name]: methods[name] === false ? true : false };
    if (!Object.values(next).some(Boolean)) { setMethodMsg(L("অন্তত একটি পেমেন্ট মাধ্যম চালু রাখতে হবে", "At least one payment method must stay active")); return; }
    const prev = methods; setMethods(next); setMethodMsg(""); setMethodBusy(name);
    try {
      const d = await api("/api/admin/settings/payment-methods", { method: "POST", body: JSON.stringify({ methods: next }) });
      setMethods(d.data);
      setMethodMsg(L("সেভ হয়েছে — বন্ধ মাধ্যম চেকআউটে দেখা যাবে না", "Saved — inactive methods are hidden from checkout"));
    } catch (e: any) { setMethods(prev); setMethodMsg(e.message); }
    setMethodBusy("");
  }
  function onFile(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { setMsg(L("শুধু ছবি আপলোড করুন", "Upload an image only")); return; }
    if (file.size > 4 * 1024 * 1024) { setMsg(L("ছবি ৪MB-এর বেশি", "Image larger than 4MB")); return; }
    const reader = new FileReader();
    reader.onload = () => { setDataUrl(String(reader.result)); setPreview(String(reader.result)); setMsg(""); };
    reader.onerror = () => setMsg(L("ছবি পড়া যায়নি — আবার চেষ্টা করুন", "Could not read the image — try again"));
    reader.readAsDataURL(file);
  }
  async function save() {
    setBusy(true); setMsg("");
    try {
      const d = await api("/api/admin/settings/payment-qr", { method: "POST", body: JSON.stringify({ dataUrl: dataUrl || undefined, instructions, accountName }) });
      setQr(d.data); setDataUrl(""); setPreview("");
      setMsg(L("Bangla QR সেভ হয়েছে — চেকআউটে এখন দেখা যাবে", "Bangla QR saved — now shown in checkout") + (d.provider ? ` (${d.provider})` : ""));
    } catch (e: any) { setMsg(e.message); }
    setBusy(false);
  }
  async function remove() {
    if (!confirm(L("QR ছবি মুছে ফেলবেন?", "Remove the QR image?"))) return;
    setBusy(true);
    try {
      const d = await api("/api/admin/settings/payment-qr", { method: "DELETE" });
      setQr(d.data); setInstructions(""); setAccountName(""); setPreview(""); setDataUrl("");
      setMsg(L("QR মুছে ফেলা হয়েছে", "QR removed"));
    } catch (e: any) { setMsg(e.message); }
    setBusy(false);
  }
  const input = "w-full min-h-[44px] border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white";
  const shown = preview || qr?.imageUrl || "";
  // King 2026-12-28: future-ready list. Live checkout = COD + Bangla QR only.
  // bKash/Nagad/Rocket (merchant account hole) ekhane `future: false` kore
  // dilei toggle chalu hobe — future method add korar ekmatro jayga ei list.
  // Future entry checkout-e dekhay na, auto-Paid claim nai.
  const groups: { icon: any; title: string; items: { name: string; label: string; future?: boolean }[] }[] = [
    { icon: Banknote, title: L("ক্যাশ", "Cash"), items: [{ name: "COD", label: L("ক্যাশ অন ডেলিভারি", "Cash on Delivery") }] },
    { icon: Smartphone, title: L("মোবাইল ব্যাংকিং", "Mobile Banking"), items: [
      { name: "BanglaQR", label: "Bangla QR" },
      { name: "bKash", label: "bKash", future: true },
      { name: "Nagad", label: "Nagad", future: true },
      { name: "Rocket", label: "Rocket", future: true },
      { name: "Upay", label: "Upay", future: true },
      { name: "OKWallet", label: "OK Wallet", future: true },
    ] },
    { icon: Landmark, title: L("ব্যাংক", "Bank"), items: [{ name: "Bank", label: L("ব্যাংক", "Bank"), future: true }] },
    { icon: CreditCard, title: L("কার্ড পেমেন্ট", "Card Payment"), items: [
      { name: "Visa", label: L("Visa কার্ড", "Visa Card"), future: true },
      { name: "Mastercard", label: "Mastercard", future: true },
    ] },
  ];
  return (<>
    <Reveal>
      <div className="bg-white rounded-3xl shadow-sm p-5 space-y-4">
        <h2 className="font-black text-lg">Bangla QR</h2>
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img decoding="async" src={optimizedImage(shown, 640)} alt="Bangla QR" className="w-64 max-w-full mx-auto rounded-2xl border p-2" />
        ) : (
          <p className="text-center text-slate-400 bg-slate-50 rounded-2xl py-10 px-4"><Camera size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("এখনো QR যোগ করা হয়নি — চেকআউটে কাস্টমার দেখবে অ্যাডমিন শীঘ্রই যোগ করবেন", "No QR added yet — checkout shows admin will add it soon")}</p>
        )}
        <input ref={fileRef} type="file" accept="image/*" className="sr-only absolute opacity-0 pointer-events-none" onChange={e => { const f = e.target.files; e.target.value = ""; onFile(f); }} />
        <button type="button" onClick={() => fileRef.current?.click()} className="w-full min-h-[48px] border-2 border-dashed border-purple-300 text-purple-700 font-bold py-3 rounded-2xl flex items-center justify-center gap-2 active:scale-[0.99]">
          <Upload size={18} /> {L("QR ছবি আপলোড করুন", "Upload QR image")}
        </button>
        <input value={accountName} onChange={e => setAccountName(e.target.value)} className={input}
          aria-label={L("অ্যাকাউন্টের নাম (ঐচ্ছিক) — যেমন Firoza Super Shop", "Account name (optional) — e.g. Firoza Super Shop")} placeholder={L("অ্যাকাউন্টের নাম (ঐচ্ছিক) — যেমন Firoza Super Shop", "Account name (optional) — e.g. Firoza Super Shop")} />
        <textarea value={instructions} onChange={e => setInstructions(e.target.value)} className={input} rows={3}
          aria-label={L("কাস্টমারের জন্য নির্দেশনা (ঐচ্ছিক)", "Instructions for customers (optional)")} placeholder={L("কাস্টমারের জন্য নির্দেশনা (ঐচ্ছিক)", "Instructions for customers (optional)")} />
        {msg && <p role="status" className="text-sm font-bold bg-purple-50 text-purple-800 rounded-xl p-3">{msg}</p>}
        <div className="flex flex-wrap gap-3">
          <button disabled={busy} onClick={save} className="grad text-white font-black px-6 py-3 min-h-[48px] rounded-full disabled:opacity-40 flex items-center gap-2 active:scale-[0.98]">
            <Save size={18} /> {busy ? L("সেভ হচ্ছে…", "Saving…") : L("সেভ করুন", "Save")}
          </button>
          {qr?.configured && (
            <button disabled={busy} onClick={remove} className="border-2 border-red-200 text-red-600 font-bold px-6 py-3 min-h-[48px] rounded-full flex items-center gap-2 active:scale-[0.98]">
              <Trash2 size={18} /> {L("QR মুছুন", "Remove QR")}
            </button>
          )}
        </div>
      </div>
    </Reveal>
    <Reveal>
      <div className="bg-white rounded-3xl shadow-sm p-5 space-y-3">
        <h2 className="font-black text-lg"><CreditCard size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("পেমেন্ট মাধ্যম চালু / বন্ধ", "Payment Methods On / Off")}</h2>
        <p className="text-sm text-slate-500">{L("এখন চালু: COD + Bangla QR। bKash / Nagad / Rocket Future — merchant account hole ekhane thekei chalu hobe, ekhon checkout-e dekhay na। বন্ধ করা মাধ্যম চেকআউটে দেখা যাবে না।", "Live now: COD + Bangla QR. bKash / Nagad / Rocket are Future — they will be enabled from here once the merchant account is ready; not shown at checkout now. Inactive methods are hidden from checkout.")}</p>
        {groups.map(group => (
          <div key={group.title} className="space-y-2">
            <h3 className="font-black text-sm pt-2"><group.icon size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px] text-purple-700" />{group.title}</h3>
            {group.items.map(({ name, label, future }) => {
              const on = !future && methods[name] !== false;
              return (
                <div key={name} className="flex items-center justify-between border rounded-2xl px-4 py-3">
                  <span className="font-bold flex items-center gap-3"><PaymentLogo method={name} /><span>{label}</span></span>
                  <button type="button" disabled={future || !!methodBusy} onClick={() => toggleMethod(name)} aria-pressed={on} aria-label={label}
                    className={`relative w-14 h-11 shrink-0 rounded-full transition-colors active:scale-95 ${on ? "bg-green-600" : "bg-slate-300"}`}>
                    <span aria-hidden="true" className={`absolute top-1/2 -translate-y-1/2 w-6 h-6 bg-white rounded-full shadow transition-all ${on ? "left-7" : "left-1"}`} />
                  </button>
                  <span className={`text-sm font-black w-20 text-right ${future ? "text-amber-600" : on ? "text-green-600" : "text-slate-400"}`}>{future ? L("Future", "Future") : on ? L("চালু", "Active") : L("বন্ধ", "Inactive")}</span>
                </div>
              );
            })}
          </div>
        ))}
        {methodMsg && <p role="status" className="text-sm font-bold bg-purple-50 text-purple-800 rounded-xl p-3">{methodMsg}</p>}
      </div>
    </Reveal>
  </>);
}
