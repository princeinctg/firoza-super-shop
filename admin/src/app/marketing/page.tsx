"use client";
import { Bell, Check, Save, Download, Flame, Lock, MessageCircle, Target, ThumbsUp, TriangleAlert, Users, Zap, Sparkles,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api, API, fetchApi, pickServerMessage, isOperator, timeoutSignal, handleUnauthorized, refreshStaffSessionDetailed, fmtDate, fmtDateTime } from "@/lib/api";
import { useLang } from "@/lib/i18n";

// Admin marketing settings (King): Meta Pixel, Facebook Page/chat,
// hashed Custom Audience export, honest WhatsApp/Facebook status.
export default function AdminMarketing() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [form, setForm] = useState<any>({
    pixelId: "", facebookPageUrl: "", facebookPageId: "",
    messengerUsername: "", chatEnabled: true, consentBanner: true,
  });
  const [status, setStatus] = useState<any>(null);
  const [audience, setAudience] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const emptyCamp = { _id: "", title: "", message: "", category: "mega",
    discountPercent: "", link: "/shop", image: "", publishAt: "", expiresAt: "", activeCampaign: true };
  const [camp, setCamp] = useState<any>(emptyCamp);
  // Audit fix: datetime-local is Dhaka wall time. Fill from UTC instant
  // shifted +6h; save by parsing the value as +06:00 (browser timezone
  // must not shift the campaign by hours).
  const toDhakaLocal = (v: any) => v
    ? new Date(new Date(v).getTime() + 6 * 3600_000).toISOString().slice(0, 16) : "";
  const fromDhakaLocal = (v: any) => v
    ? new Date(`${v}:00+06:00`).toISOString() : undefined;
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const loadCampaigns = () => { if (!isOperator())
    api("/api/admin/notification-campaigns").then(d => setCampaigns(d.data || [])).catch(() => {}); };
  const saveCampaign = async (e: any) => {
    e.preventDefault();
    try {
      const body = { ...camp, discountPercent: camp.discountPercent === "" ? undefined : Number(camp.discountPercent),
        image: camp.image?.trim() || undefined,
        publishAt: fromDhakaLocal(camp.publishAt), expiresAt: fromDhakaLocal(camp.expiresAt) };
      if (camp._id) await api(`/api/admin/notification-campaigns/${camp._id}`, { method: "PATCH", body: JSON.stringify(body) });
      else await api("/api/admin/notification-campaigns", { method: "POST", body: JSON.stringify(body) });
      setCamp(emptyCamp); loadCampaigns();
      setMsg(L("বড় অফার হিরো ক্যাম্পেইন সেভ হয়েছে — কাস্টমার + গেস্ট হোমে দেখাবে", "Big Offer Hero campaign saved — it will show on the customer + guest home"));
    } catch (err: any) { setMsg(err.message); }
  };
  const deleteCampaign = async (id: string) => {
    try { await api(`/api/admin/notification-campaigns/${id}`, { method: "DELETE" }); loadCampaigns(); }
    catch (err: any) { setMsg(err.message); }
  };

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
  useEffect(() => { load(); loadCampaigns(); }, []);

  const save = async (e: any) => {
    e.preventDefault();
    try {
      const d = await api("/api/admin/settings/marketing",
        { method: "POST", body: JSON.stringify(form) });
      setStatus(d.data); setMsg(L("মার্কেটিং সেটিংস সেভ হয়েছে", "Marketing settings saved"));
    } catch (err: any) { setMsg(err.message); }
  };

  const downloadCsv = async (retried = false) => {
    try {
      const t = localStorage.getItem("firoza-admin-token");
      const timer = timeoutSignal(60_000);
      const r = await fetchApi("/api/admin/marketing/export.csv",
        { signal: timer.signal, headers: t ? { Authorization: `Bearer ${t}` } : {} })
        .finally(() => timer.done());
      if (r.status === 401 && !retried) {
        const s = await refreshStaffSessionDetailed().catch(() => "transient" as const);
        if (s === "ok") return downloadCsv(true);
      }
      if (handleUnauthorized(r.status)) throw new Error(L("সেশন শেষ — আবার লগইন করুন", "Session expired — please login again"));
      if (!r.ok) throw new Error(L("ডাউনলোড হয়নি", "Download failed"));
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "firoza-meta-audience-hashed.csv";
      a.click(); URL.revokeObjectURL(a.href);
      setMsg(L("হ্যাশ করা কাস্টমার লিস্ট ডাউনলোড হয়েছে — Meta Ads Manager-এ Custom Audience হিসেবে আপলোড করুন", "Hashed customer list downloaded — upload it in Meta Ads Manager as a Custom Audience"));
    } catch (err: any) { setMsg(err.message); }
  };

  const input = "w-full min-h-[48px] border rounded-xl px-4 py-3 outline-none focus:border-purple-500 bg-white";
  const badge = (ok: boolean, yes: string, no: string) => (
    <span className={`inline-flex items-center font-black text-sm px-3 py-1.5 rounded-full ${ok ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-800"}`}>
      {ok ? <><Check size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{yes}</> : <><TriangleAlert size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{no}</>}
    </span>
  );

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl sm:text-3xl font-black mb-4"><Target size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("মার্কেটিং", "Marketing")}</h1>
      {msg && <p role="status" className="bg-purple-50 text-purple-800 rounded-xl p-3 mb-3 text-sm font-bold">{msg}</p>}

      <div className="bg-white rounded-3xl shadow-sm p-5 mb-4 space-y-3">
        <h2 className="font-black text-lg">{L("অবস্থা", "Status")}</h2>
        <div className="flex flex-wrap gap-2">
          {badge(!!status?.pixelConfigured, L("Meta Pixel চালু", "Meta Pixel on"), L("Meta Pixel ID বসানো নেই", "No Meta Pixel ID set"))}
          {badge(!!status?.capiConfigured, L("Conversions API চালু", "Conversions API on"), L("CAPI টোকেন নেই (সার্ভার env)", "No CAPI token (server env)"))}
          {badge(!!status?.chatEnabled, L("Facebook চ্যাট বাটন চালু", "Facebook chat button on"), L("Facebook Page/চ্যাট বসানো নেই", "No Facebook Page/chat set"))}
          {badge(!!status?.whatsappConfigured, L("WhatsApp অটো মেসেজ চালু", "WhatsApp auto message on"), L("WhatsApp অটো মেসেজ বন্ধ", "WhatsApp auto message off"))}
        </div>
        <p className="text-sm text-slate-600 bg-amber-50 rounded-xl p-3">
          <MessageCircle size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {status?.whatsappNote ? pickServerMessage(status.whatsappNote) : L("WhatsApp অটো মেসেজের জন্য Meta টোকেন লাগবে।", "WhatsApp auto messages need a Meta token.")}
        </p>
        <p className="text-sm text-slate-600 bg-blue-50 rounded-xl p-3">
          <ThumbsUp size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {status?.facebookNote ? pickServerMessage(status.facebookNote) :
            L("Facebook Page যোগ করলেই কাস্টমারের তথ্য অটো আসে না — শুধু সম্মতি দেওয়া কাস্টমারের তথ্যই ব্যবহার করা যায়।", "Adding a Facebook Page does not bring customer data automatically — only consented customers' data can be used.")}
        </p>
      </div>

      <form onSubmit={save} className="bg-white rounded-3xl shadow-sm p-5 mb-4 space-y-3">
        <h2 className="font-black text-lg">Meta Pixel + Facebook Page</h2>
        <label className="block text-sm font-bold">Meta Pixel ID
          <input disabled={isOperator()} value={form.pixelId} inputMode="numeric"
            onChange={e => setForm({ ...form, pixelId: e.target.value })}
            aria-label={L("যেমন 123456789012345", "e.g. 123456789012345")} placeholder={L("যেমন 123456789012345", "e.g. 123456789012345")} className={input} />
        </label>
        <label className="block text-sm font-bold">{L("Facebook Page লিংক", "Facebook Page link")}
          <input disabled={isOperator()} value={form.facebookPageUrl}
            onChange={e => setForm({ ...form, facebookPageUrl: e.target.value })}
            placeholder="https://www.facebook.com/yourpage" className={input} />
        </label>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block text-sm font-bold">{L("Messenger ব্যবহারকারীর নাম (চ্যাটের জন্য)", "Messenger username (for chat)")}
            <input disabled={isOperator()} value={form.messengerUsername}
              onChange={e => setForm({ ...form, messengerUsername: e.target.value })}
              placeholder="yourpage" className={input} />
          </label>
          <label className="block text-sm font-bold">{L("Facebook Page ID (ঐচ্ছিক)", "Facebook Page ID (optional)")}
            <input disabled={isOperator()} value={form.facebookPageId} inputMode="numeric"
              onChange={e => setForm({ ...form, facebookPageId: e.target.value })}
              aria-label={L("সংখ্যা", "Number")} placeholder={L("সংখ্যা", "Number")} className={input} />
          </label>
        </div>
        <label className="flex min-h-[44px] items-center gap-2 text-sm font-bold cursor-pointer">
          <input disabled={isOperator()} type="checkbox" checked={!!form.chatEnabled}
            onChange={e => setForm({ ...form, chatEnabled: e.target.checked })}
            className="w-4 h-4 accent-purple-700" />
          {L("ওয়েবসাইটে Facebook Page + Messenger চ্যাট বাটন দেখাও", "Show Facebook Page + Messenger chat button on the website")}
        </label>
        <label className="flex min-h-[44px] items-center gap-2 text-sm font-bold cursor-pointer">
          <input disabled={isOperator()} type="checkbox" checked={!!form.consentBanner}
            onChange={e => setForm({ ...form, consentBanner: e.target.checked })}
            className="w-4 h-4 accent-purple-700" />
          {L("কাস্টমারের সম্মতির ব্যানার দেখাও (সম্মতি ছাড়া Pixel চলবে না)", "Show customer consent banner (Pixel will not run without consent)")}
        </label>
        {isOperator() ? <p className="bg-amber-50 text-amber-800 rounded-xl p-3 text-sm font-bold"><Lock size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("মার্কেটিং সেটিং বদলানো শুধু অ্যাডমিনের জন্য — অপারেটর শুধু দেখতে পারবে।", "Changing marketing settings is admin-only — operators can only view.")}</p> : <button className="grad text-white font-black px-6 py-3 rounded-full"><Save size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("সেভ করুন", "Save")}</button>}
        <p className="text-xs text-slate-500">
          {L("Conversions API টোকেন আর WhatsApp টোকেন এখানে বসে না — সেগুলো সার্ভারের env-এ (META_CAPI_ACCESS_TOKEN, WHATSAPP_TOKEN) নিরাপদে থাকে, কখনো ওয়েবসাইটে দেখা যায় না।", "The Conversions API token and WhatsApp token are not entered here — they stay safely in the server env (META_CAPI_ACCESS_TOKEN, WHATSAPP_TOKEN) and never appear on the website.")}
        </p>
      </form>


      {!isOperator() && (
      <div className="bg-white rounded-3xl shadow-sm p-5 mb-4 space-y-3">
        <h2 className="font-black text-lg"><Bell size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("বড় অফার হিরো (কাস্টমার + গেস্ট হোম) + নোটিফিকেশন ক্যাম্পেইন", "Big Offer Hero (customer + guest home) + notification campaign")}</h2>
        <p className="text-sm text-slate-600">{L("চালু ক্যাম্পেইন কাস্টমার ও গেস্ট — দুই হোম পেজের একদম উপরে বড় অফার ব্যানার হিসেবে দেখাবে: বড় শিরোনাম, ছাড় %, Shop Now বাটন আর মেয়াদ থাকলে লাইভ কাউন্টডাউন টাইমার (দিন/ঘণ্টা/মিনিট/সেকেন্ড)। মেয়াদ শেষ হলেই ব্যানার নিজে থেকে সরে যাবে। নতুন কাস্টমার পুরোনো নোটিফিকেশন পাবে না; “সবার জন্য চালু” টিক দিলে মেয়াদ থাকা পর্যন্ত নতুন সাইনআপও এই ক্যাম্পেইন দেখবে।", "The active campaign shows as the big offer banner at the very top of both the customer and guest home pages: big title, discount %, Shop Now button and — when an expiry is set — a live countdown timer (Days/Hours/Mins/Secs). The banner removes itself when the expiry passes. New customers never receive old notifications; tick “active for everyone” and new signups also see this campaign while it is valid.")}</p>
        <form onSubmit={saveCampaign} className="space-y-3">
          <input required value={camp.title} onChange={e => setCamp({ ...camp, title: e.target.value })}
            aria-label={L("শিরোনাম — যেমন ধামাকা অফার!", "Title — e.g. Dhamaka offer!")} placeholder={L("শিরোনাম — যেমন ধামাকা অফার!", "Title — e.g. Dhamaka offer!")} className={input} />
          <textarea value={camp.message} onChange={e => setCamp({ ...camp, message: e.target.value })}
            aria-label={L("বিস্তারিত লিখুন", "Write details")} placeholder={L("বিস্তারিত লিখুন", "Write details")} className={input} rows={2} />
          <div className="grid sm:grid-cols-3 gap-3">
            <select aria-label={L("ক্যাম্পেইনের ধরন", "Campaign type")} value={camp.category} onChange={e => setCamp({ ...camp, category: e.target.value })} className={input}>
              <option value="mega">{L("ধামাকা / মেগা অফার", "Mega / Dhamaka")}</option>
              <option value="offers">{L("অফার", "Offer")}</option>
              <option value="products">{L("পণ্য", "Product")}</option>
            </select>
            <input type="number" min={0} max={100} value={camp.discountPercent}
              onChange={e => setCamp({ ...camp, discountPercent: e.target.value })}
              aria-label={L("ছাড় %", "Discount %")} placeholder={L("ছাড় %", "Discount %")} className={input} />
            <input value={camp.link} onChange={e => setCamp({ ...camp, link: e.target.value })}
              aria-label={L("Shop Now লিংক — /shop", "Shop Now link — /shop")} placeholder={L("Shop Now লিংক — /shop", "Shop Now link — /shop")} className={input} />
          </div>
          <input value={camp.image} onChange={e => setCamp({ ...camp, image: e.target.value })}
            aria-label={L("ব্যানার ছবির লিংক (ঐচ্ছিক) — https://…", "Banner image URL (optional) — https://…")} placeholder={L("ব্যানার ছবির লিংক (ঐচ্ছিক) — https://…", "Banner image URL (optional) — https://…")} className={input} />
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block text-sm font-bold">{L("প্রকাশের সময় (খালি = এখনই)", "Publish time (empty = now)")}
              <input type="datetime-local" value={camp.publishAt}
                onChange={e => setCamp({ ...camp, publishAt: e.target.value })} className={input} /></label>
            <label className="block text-sm font-bold">{L("মেয়াদ শেষ (কাউন্টডাউন টাইমারের জন্য আবশ্যক)", "Expires (required for the countdown timer)")}
              <input type="datetime-local" value={camp.expiresAt}
                onChange={e => setCamp({ ...camp, expiresAt: e.target.value })} className={input} /></label>
          </div>
          <p className="text-xs font-bold text-amber-700 bg-amber-50 rounded-xl p-3">{L("কাউন্টডাউন টাইমার চাইলে মেয়াদ শেষের তারিখ-সময় অবশ্যই দিন — ওই সময় পর্যন্ত ব্যানারে দিন/ঘণ্টা/মিনিট/সেকেন্ড গুনতে থাকবে, তারপর ব্যানার সরে যাবে। মেয়াদ খালি রাখলে টাইমার ছাড়া শুধু “সীমিত সময়” লেখা দেখাবে।", "For the countdown timer you must set the expiry date & time — the banner counts down Days/Hours/Mins/Secs until then, then removes itself. Leave expiry empty and it shows only “Limited time” with no timer.")}</p>
          <label className="flex min-h-[44px] items-center gap-2 text-sm font-bold cursor-pointer">
            <input type="checkbox" checked={!!camp.activeCampaign}
              onChange={e => setCamp({ ...camp, activeCampaign: e.target.checked })}
              className="w-4 h-4 accent-purple-700" />
            {L("সবার জন্য চালু (নতুন সাইনআপও দেখবে, মেয়াদ পর্যন্ত)", "Active for everyone (new signups too, until expiry)")}
          </label>
          <div className="flex gap-2">
            <button className="inline-flex min-h-[48px] items-center grad text-white font-black px-6 py-3 rounded-full">
              {camp._id ? L("ক্যাম্পেইন আপডেট", "Update campaign") : L("ক্যাম্পেইন প্রকাশ করুন", "Publish campaign")}</button>
            {camp._id && <button type="button" onClick={() => setCamp(emptyCamp)}
              className="inline-flex min-h-[48px] items-center bg-slate-100 font-black px-5 py-3 rounded-full">{L("বাতিল", "Cancel")}</button>}
          </div>
        </form>
        {campaigns.length > 0 && (
          <div className="space-y-2">
            {campaigns.map((c: any) => (
              <div key={c._id} className="flex flex-wrap items-center gap-2 border rounded-2xl px-3 py-2 text-sm">
                <b className="min-w-0 break-words">{c.category === "mega" ? <Zap size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> : c.category === "offers" ? <Flame size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> : <Sparkles size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />} {c.title}</b>
                <span className="text-xs text-slate-500">
                  {c.publishAt && new Date(c.publishAt) > new Date()
                    ? L("নির্ধারিত", "Scheduled") + " " + fmtDateTime(c.publishAt)
                    : L("প্রকাশিত", "Published")}
                  {c.expiresAt ? " • " + L("মেয়াদ", "until") + " " + fmtDate(c.expiresAt) : ""}
                  {c.activeCampaign ? <> • <Check size={13} strokeWidth={2.2} aria-hidden="true" className="mr-0.5 inline-block shrink-0 align-[-2px]" />{L("সবার জন্য চালু", "active for all")}</> : ""}
                </span>
                <span className="ml-auto flex gap-2">
                  <button type="button" className="text-purple-700 font-bold" onClick={() => setCamp({
                    _id: c._id, title: c.title || "", message: c.message || "", category: c.category || "mega",
                    discountPercent: c.discountPercent ?? "", link: c.link || "/shop", image: c.image || "",
                    publishAt: toDhakaLocal(c.publishAt),
                    expiresAt: toDhakaLocal(c.expiresAt),
                    activeCampaign: !!c.activeCampaign })}>{L("এডিট", "Edit")}</button>
                  <button type="button" className="text-red-600 font-bold" onClick={() => deleteCampaign(c._id)}>{L("মুছুন", "Delete")}</button>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    )}

      <div className="bg-white rounded-3xl shadow-sm p-5 space-y-3">
        <h2 className="font-black text-lg"><Users size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("বিজ্ঞাপনের কাস্টমার লিস্ট (Custom Audience)", "Ad customer list (Custom Audience)")}</h2>
        <p className="text-sm text-slate-600">
          {L("শুধু যেসব কাস্টমার মার্কেটিংয়ে সম্মতি দিয়েছে তাদের তথ্য, হ্যাশ (গোপন কোড) করে CSV দেওয়া হয় — আসল ইমেইল/মোবাইল ফাইলে থাকে না।", "Only customers who consented to marketing are included, hashed (secret-coded) in the CSV — real emails/mobiles are not in the file.")}
          {audience && <> {L("এখন সম্মতি দেওয়া কাস্টমার:", "Consented customers now:")} <b>{audience.consentedCount}</b>
            {L(` (মোট নিবন্ধিত ${audience.totalCustomers} জন)।`, ` (of ${audience.totalCustomers} registered).`)}</>}
        </p>
        {isOperator() ? <p className="bg-amber-50 text-amber-800 rounded-xl p-3 text-sm font-bold"><Lock size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("কাস্টমার লিস্ট ডাউনলোড শুধু অ্যাডমিনের জন্য।", "Customer list download is admin-only.")}</p> : <button onClick={() => downloadCsv()}
          className="bg-[#1877F2] text-white font-black px-6 py-3 rounded-full">
          <Download size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("হ্যাশ করা CSV ডাউনলোড", "Download hashed CSV")}
        </button>}
        <p className="text-xs text-slate-500">
          {L("Meta Ads Manager > Audiences > Create Custom Audience > Customer list-এ এই ফাইল আপলোড করলে ওই কাস্টমারদের আবার বিজ্ঞাপন দেখানো যাবে।", "Upload this file in Meta Ads Manager > Audiences > Create Custom Audience > Customer list to show ads to those customers again (retargeting).")}
        </p>
      </div>
    </div>
  );
}
