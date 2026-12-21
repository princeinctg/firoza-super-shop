"use client";
import { useEffect, useRef, useState } from "react";
import { QrCode, Upload, Trash2, Save } from "lucide-react";
import { Reveal } from "@/components/Shell";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";

export default function AdminSettings() {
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
  const fileRef = useRef<HTMLInputElement>(null);

  async function load() {
    try {
      const d = await api("/api/admin/settings/payment-qr");
      setQr(d.data); setInstructions(d.data.instructions || ""); setAccountName(d.data.accountName || "");
    } catch (e: any) { setMsg("❌ " + e.message); }
  }
  useEffect(() => { load(); }, []);

  function onFile(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { setMsg("❌ " + L("শুধু ছবি আপলোড করুন", "Upload an image only")); return; }
    if (file.size > 4 * 1024 * 1024) { setMsg("❌ " + L("ছবি ৪MB-এর বেশি", "Image larger than 4MB")); return; }
    const reader = new FileReader();
    reader.onload = () => { setDataUrl(String(reader.result)); setPreview(String(reader.result)); setMsg(""); };
    reader.readAsDataURL(file);
  }

  async function save() {
    setBusy(true); setMsg("");
    try {
      const d = await api("/api/admin/settings/payment-qr", {
        method: "POST",
        body: JSON.stringify({ dataUrl: dataUrl || undefined, instructions, accountName }),
      });
      setQr(d.data); setDataUrl(""); setPreview("");
      setMsg("✅ " + L("Bangla QR সেভ হয়েছে — checkout-এ এখন দেখা যাবে", "Bangla QR saved — now shown in checkout") + (d.provider ? ` (${d.provider})` : ""));
    } catch (e: any) { setMsg("❌ " + e.message); }
    setBusy(false);
  }

  async function remove() {
    if (!confirm(L("QR ছবি মুছে ফেলবেন?", "Remove the QR image?"))) return;
    setBusy(true);
    try {
      const d = await api("/api/admin/settings/payment-qr", { method: "DELETE" });
      setQr(d.data); setInstructions(""); setAccountName(""); setPreview(""); setDataUrl("");
      setMsg("✅ " + L("QR মুছে ফেলা হয়েছে", "QR removed"));
    } catch (e: any) { setMsg("❌ " + e.message); }
    setBusy(false);
  }

  const input = "w-full border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white";
  const shown = preview || qr?.imageUrl || "";
  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <Reveal>
        <h1 className="text-2xl font-black flex items-center gap-2"><QrCode /> {L("সেটিংস — Bangla QR পেমেন্ট", "Settings — Bangla QR Payment")}</h1>
        <p className="text-sm text-slate-500 mt-2">
          {L("দোকানের Bangla QR ছবি আপলোড করুন। কাস্টমার checkout-এ bKash / Bangla QR বেছে নিলে এই QR দেখবে, স্ক্যান করে পে করবে। অর্ডার Pending/Unpaid থাকবে — টাকা পেয়েছেন কিনা যাচাই করে অর্ডার থেকে Paid করবেন। অটো Paid হবে না।",
             "Upload the shop Bangla QR image. Customers choosing bKash / Bangla QR in checkout see this QR and pay by scanning. Orders stay Pending/Unpaid — verify the money arrived, then mark Paid from Orders. Never auto-Paid.")}
        </p>
      </Reveal>
      <Reveal>
        <div className="bg-white rounded-3xl shadow-sm p-5 space-y-4">
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shown} alt="Bangla QR" className="w-64 max-w-full mx-auto rounded-2xl border p-2" />
          ) : (
            <p className="text-center text-slate-400 bg-slate-50 rounded-2xl py-10 px-4">📷 {L("এখনো QR যোগ করা হয়নি — checkout-এ কাস্টমার দেখবে অ্যাডমিন শীঘ্রই যোগ করবেন", "No QR added yet — checkout shows admin will add it soon")}</p>
          )}
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => onFile(e.target.files)} />
          <button type="button" onClick={() => fileRef.current?.click()}
            className="w-full border-2 border-dashed border-purple-300 text-purple-700 font-bold py-3 rounded-2xl flex items-center justify-center gap-2">
            <Upload size={18} /> {L("QR ছবি আপলোড করুন", "Upload QR image")}
          </button>
          <input value={accountName} onChange={e => setAccountName(e.target.value)} className={input}
            placeholder={L("অ্যাকাউন্টের নাম (ঐচ্ছিক) — যেমন Firoza Super Shop", "Account name (optional) — e.g. Firoza Super Shop")} />
          <textarea value={instructions} onChange={e => setInstructions(e.target.value)} className={input} rows={3}
            placeholder={L("কাস্টমারের জন্য নির্দেশনা (ঐচ্ছিক)", "Instructions for customers (optional)")} />
          {msg && <p className="text-sm bg-purple-50 text-purple-800 rounded-xl p-3">{msg}</p>}
          <div className="flex flex-wrap gap-3">
            <button disabled={busy} onClick={save} className="grad text-white font-black px-6 py-3 rounded-full disabled:opacity-40 flex items-center gap-2">
              <Save size={18} /> {busy ? L("সেভ হচ্ছে…", "Saving…") : L("সেভ করুন", "Save")}
            </button>
            {qr?.configured && (
              <button disabled={busy} onClick={remove} className="border-2 border-red-200 text-red-600 font-bold px-6 py-3 rounded-full flex items-center gap-2">
                <Trash2 size={18} /> {L("QR মুছুন", "Remove QR")}
              </button>
            )}
          </div>
        </div>
      </Reveal>
    </div>
  );
}
