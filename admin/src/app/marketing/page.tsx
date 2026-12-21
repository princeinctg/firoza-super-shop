"use client";
import { useEffect, useState } from "react";
import { api, API } from "@/lib/api";

// Admin marketing settings (King): Meta Pixel, Facebook Page/chat,
// hashed Custom Audience export, honest WhatsApp/Facebook status.
export default function AdminMarketing() {
  const [form, setForm] = useState<any>({
    pixelId: "", facebookPageUrl: "", facebookPageId: "",
    messengerUsername: "", chatEnabled: true, consentBanner: true,
  });
  const [status, setStatus] = useState<any>(null);
  const [audience, setAudience] = useState<any>(null);
  const [msg, setMsg] = useState("");

  const load = () => {
    api("/api/admin/settings/marketing").then(d => {
      setStatus(d.data);
      setForm({
        pixelId: d.data.pixelId || "", facebookPageUrl: d.data.facebookPageUrl || "",
        facebookPageId: d.data.facebookPageId || "",
        messengerUsername: d.data.messengerUsername || "",
        chatEnabled: d.data.chatEnabled !== false,
        consentBanner: d.data.consentBanner !== false,
      });
    }).catch(e => setMsg(e.message));
    api("/api/admin/marketing/audience").then(d => setAudience(d.data)).catch(() => {});
  };
  useEffect(() => { load(); }, []);

  const save = async (e: any) => {
    e.preventDefault();
    try {
      const d = await api("/api/admin/settings/marketing",
        { method: "POST", body: JSON.stringify(form) });
      setStatus(d.data); setMsg("✅ মার্কেটিং সেটিংস সেভ হয়েছে");
    } catch (err: any) { setMsg(err.message); }
  };

  const downloadCsv = async () => {
    try {
      const t = localStorage.getItem("firoza-admin-token");
      const r = await fetch(API + "/api/admin/marketing/export.csv",
        { headers: t ? { Authorization: `Bearer ${t}` } : {} });
      if (!r.ok) throw new Error("Download failed");
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "firoza-meta-audience-hashed.csv";
      a.click(); URL.revokeObjectURL(a.href);
      setMsg("✅ হ্যাশ করা কাস্টমার লিস্ট ডাউনলোড হয়েছে — Meta Ads Manager-এ Custom Audience হিসেবে আপলোড করুন");
    } catch (err: any) { setMsg(err.message); }
  };

  const input = "w-full border rounded-xl px-4 py-3 outline-none focus:border-purple-500 bg-white";
  const badge = (ok: boolean, yes: string, no: string) => (
    <span className={`font-black text-sm px-3 py-1 rounded-full ${ok ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-800"}`}>
      {ok ? "✅ " + yes : "⚠️ " + no}
    </span>
  );

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl sm:text-3xl font-black mb-4">🎯 মার্কেটিং / Marketing</h1>
      {msg && <p className="bg-purple-50 text-purple-800 rounded-xl p-3 mb-3 text-sm font-bold">{msg}</p>}

      <div className="bg-white rounded-3xl shadow-sm p-5 mb-4 space-y-3">
        <h2 className="font-black text-lg">অবস্থা / Status</h2>
        <div className="flex flex-wrap gap-2">
          {badge(!!status?.pixelConfigured, "Meta Pixel চালু", "Meta Pixel ID বসানো নেই")}
          {badge(!!status?.capiConfigured, "Conversions API চালু", "CAPI token নেই (সার্ভার env)")}
          {badge(!!status?.chatEnabled, "Facebook চ্যাট বাটন চালু", "Facebook Page/চ্যাট বসানো নেই")}
          {badge(!!status?.whatsappConfigured, "WhatsApp অটো মেসেজ চালু", "WhatsApp অটো মেসেজ বন্ধ")}
        </div>
        <p className="text-sm text-slate-600 bg-amber-50 rounded-xl p-3">
          💬 {status?.whatsappNote || "WhatsApp অটো মেসেজের জন্য Meta token লাগবে।"}
        </p>
        <p className="text-sm text-slate-600 bg-blue-50 rounded-xl p-3">
          📘 {status?.facebookNote ||
            "Facebook Page যোগ করলেই কাস্টমারের তথ্য অটো আসে না — শুধু সম্মতি দেওয়া কাস্টমারের তথ্যই ব্যবহার করা যায়।"}
        </p>
      </div>

      <form onSubmit={save} className="bg-white rounded-3xl shadow-sm p-5 mb-4 space-y-3">
        <h2 className="font-black text-lg">Meta Pixel + Facebook Page</h2>
        <label className="block text-sm font-bold">Meta Pixel ID
          <input value={form.pixelId} inputMode="numeric"
            onChange={e => setForm({ ...form, pixelId: e.target.value })}
            placeholder="যেমন 123456789012345" className={input} />
        </label>
        <label className="block text-sm font-bold">Facebook Page লিংক
          <input value={form.facebookPageUrl}
            onChange={e => setForm({ ...form, facebookPageUrl: e.target.value })}
            placeholder="https://www.facebook.com/yourpage" className={input} />
        </label>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block text-sm font-bold">Messenger username (চ্যাটের জন্য)
            <input value={form.messengerUsername}
              onChange={e => setForm({ ...form, messengerUsername: e.target.value })}
              placeholder="yourpage" className={input} />
          </label>
          <label className="block text-sm font-bold">Facebook Page ID (ঐচ্ছিক)
            <input value={form.facebookPageId} inputMode="numeric"
              onChange={e => setForm({ ...form, facebookPageId: e.target.value })}
              placeholder="সংখ্যা" className={input} />
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm font-bold cursor-pointer">
          <input type="checkbox" checked={!!form.chatEnabled}
            onChange={e => setForm({ ...form, chatEnabled: e.target.checked })}
            className="w-4 h-4 accent-purple-700" />
          ওয়েবসাইটে Facebook Page + Messenger চ্যাট বাটন দেখাও
        </label>
        <label className="flex items-center gap-2 text-sm font-bold cursor-pointer">
          <input type="checkbox" checked={!!form.consentBanner}
            onChange={e => setForm({ ...form, consentBanner: e.target.checked })}
            className="w-4 h-4 accent-purple-700" />
          কাস্টমারের সম্মতির ব্যানার দেখাও (সম্মতি ছাড়া Pixel চলবে না)
        </label>
        <button className="grad text-white font-black px-6 py-3 rounded-full">সেভ করুন</button>
        <p className="text-xs text-slate-500">
          Conversions API token আর WhatsApp token এখানে বসে না — সেগুলো সার্ভারের env-এ
          (META_CAPI_ACCESS_TOKEN, WHATSAPP_TOKEN) নিরাপদে থাকে, কখনো ওয়েবসাইটে দেখা যায় না।
        </p>
      </form>

      <div className="bg-white rounded-3xl shadow-sm p-5 space-y-3">
        <h2 className="font-black text-lg">👥 বিজ্ঞাপনের কাস্টমার লিস্ট (Custom Audience)</h2>
        <p className="text-sm text-slate-600">
          শুধু যেসব কাস্টমার মার্কেটিংয়ে <b>সম্মতি দিয়েছে</b> তাদের তথ্য, হ্যাশ (গোপন কোড) করে
          CSV দেওয়া হয় — আসল ইমেইল/মোবাইল ফাইলে থাকে না।
          {audience && <> এখন সম্মতি দেওয়া কাস্টমার: <b>{audience.consentedCount}</b> জন
            (মোট নিবন্ধিত {audience.totalCustomers} জন)।</>}
        </p>
        <button onClick={downloadCsv}
          className="bg-[#1877F2] text-white font-black px-6 py-3 rounded-full">
          ⬇️ হ্যাশ করা CSV ডাউনলোড
        </button>
        <p className="text-xs text-slate-500">
          Meta Ads Manager → Audiences → Create Custom Audience → Customer list-এ এই ফাইল আপলোড করলে
          ওই কাস্টমারদের আবার বিজ্ঞাপন দেখানো যাবে (retargeting)।
        </p>
      </div>
    </div>
  );
}
