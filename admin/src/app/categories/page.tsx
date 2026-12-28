"use client";
import { LayoutGrid, Pencil, Plus, Save, Tag, Trash2, Upload, X } from "lucide-react";
import ColorIcon from "@/components/ColorIcon";
import CategoryIcon from "@/components/CategoryIcon";
import { useEffect, useState } from "react";
import { Reveal } from "@/components/Shell";
import { api } from "@/lib/api";
import { compressUpload } from "@/lib/image";
import { useLang } from "@/lib/i18n";
export default function AdminCategories() {
  const { t, lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [cats, setCats] = useState<any[] | null>(null);
  const [brands, setBrands] = useState<any[] | null>(null);
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [msg, setMsg] = useState("");
  const [editId, setEditId] = useState("");
  const [editName, setEditName] = useState("");
  const load = () => {
    api("/api/admin/categories").then(d => setCats(Array.isArray(d.data) ? d.data : [])).catch(e => { setCats([]); setMsg(e.message); });
    api("/api/admin/brands").then(d => setBrands(d.data)).catch(e => { setBrands([]); setMsg(e.message); });
  };
  useEffect(load, []);
  const patch = (kind: string, id: string, data: any) =>
    api(`/api/admin/${kind}/${id}`, { method: "PATCH", body: JSON.stringify(data) })
      .then(() => { setEditId(""); load(); }).catch(e => setMsg(e.message));
  // King: bin icon on every row — Active = deactivate, Inactive =
  // permanent delete (server blocks it while products still use it).
  const deactivate = (kind: string, row: any) => {
    const ok = row.isActive
      ? window.confirm(L(`"${row.name}" বন্ধ করবেন? কাস্টমার আর দেখবে না, পরে আবার Active করা যাবে।`, `Deactivate "${row.name}"? Customers will no longer see it; it can be reactivated later.`))
      : window.confirm(L(`"${row.name}" একদম মুছে ফেলবেন? কোনো প্রোডাক্টে থাকলে মুছা যাবে না।`, `Permanently delete "${row.name}"? It cannot be deleted while products use it.`));
    if (!ok) return;
    api(`/api/admin/${kind}/${row._id}`, { method: "DELETE" })
      .then(d => { if (d?.message) setMsg(d.message); load(); })
      .catch(e => setMsg(e.message));
  };

  // King: brand picture upload — pick a logo, preview it, then Save.
  // Picture goes to MongoDB via /api/admin/upload/image (no Cloudinary);
  // removing it brings back the official/auto logo on the shop.
  const [pendingLogo, setPendingLogo] = useState<{ id: string; name: string; file: File; preview: string } | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const pickLogo = (b: any, file: File | undefined) => {
    if (!file) return;
    if (!/^image\//.test(file.type)) { setMsg(L("শুধু ছবি দেওয়া যাবে (JPG/PNG/WebP)", "Only a picture can be uploaded (JPG/PNG/WebP)")); return; }
    if (pendingLogo) URL.revokeObjectURL(pendingLogo.preview);
    setPendingLogo({ id: b._id, name: b.name, file, preview: URL.createObjectURL(file) });
    setMsg("");
  };
  const saveLogo = async () => {
    if (!pendingLogo || logoBusy) return;
    const pending = pendingLogo;
    setLogoBusy(true);
    try {
      const dataUrl = await compressUpload(pending.file, 512, 300_000);
      const d = await api("/api/admin/upload/image", { method: "POST", body: JSON.stringify({ dataUrl }) });
      const url = d?.url || d?.data?.url || "";
      if (!url) throw new Error(L("ছবি upload হয়নি, আবার চেষ্টা করো", "Picture did not upload, try again"));
      await api(`/api/admin/brands/${pending.id}`, { method: "PATCH", body: JSON.stringify({ logo: url }) });
      setMsg(L(`✅ ${pending.name}-এর লোগো save হয়েছে — দোকানে এখন এই ছবিটাই দেখাবে`, `✅ ${pending.name} logo saved — the shop will show this picture now`));
      URL.revokeObjectURL(pending.preview);
      setPendingLogo(null);
      load();
    } catch (e: any) {
      setMsg(L(`❌ লোগো save হয়নি: ${e?.message || "upload failed"}`, `❌ Logo not saved: ${e?.message || "upload failed"}`));
    } finally { setLogoBusy(false); }
  };
  const removeLogo = (b: any) => {
    if (!window.confirm(L(`"${b.name}"-এর upload করা লোগো মুছবেন? দোকানে আবার official/auto লোগো দেখাবে।`, `Remove the uploaded logo of "${b.name}"? The shop will show the official/auto logo again.`))) return;
    api(`/api/admin/brands/${b._id}`, { method: "PATCH", body: JSON.stringify({ logo: "" }) })
      .then(() => { setMsg(L(`✅ ${b.name}-এর লোগো মুছে গেছে`, `✅ ${b.name} logo removed`)); load(); })
      .catch(e => setMsg(e.message));
  };
  const row = (kind: string, c: any) => (
    <div key={c._id} className="flex flex-wrap items-center gap-2 py-2.5 border-b last:border-0 text-sm">
      {kind === "categories" && <span aria-hidden="true" style={{ width: 30, height: 30 }} className="inline-grid shrink-0 place-items-center rounded-[28%] bg-gradient-to-br from-amber-400 to-orange-600 text-white shadow-[0_5px_12px_rgba(76,29,149,0.25)]"><CategoryIcon slug={c.slug} name={c.name} size={16} /></span>}
      {editId === c._id ? (
        <>
          <input autoFocus value={editName} onChange={e => setEditName(e.target.value)}
            aria-label={L("নতুন নাম", "New name")}
            className="flex-1 min-w-[120px] min-h-[44px] border rounded-xl px-3 py-2 outline-none focus:border-purple-500 bg-white" />
          <button onClick={() => { if (editName.trim()) patch(kind, c._id, { name: editName.trim() }); }}
            aria-label={L("নাম সেভ করুন", "Save name")} className="grid h-11 w-11 place-items-center grad text-white font-bold rounded-xl"><Save size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></button>
          <button onClick={() => setEditId("")} aria-label={L("বাতিল", "Cancel")} className="grid h-11 w-11 place-items-center bg-slate-100 font-bold rounded-xl"><X size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></button>
          {/* edit-mode bin: every row keeps its bin */}
          <button onClick={() => deactivate(kind, c)} aria-label={L(`${c.name} মুছুন`, `Delete ${c.name}`)} className="grid h-11 w-11 place-items-center rounded-full text-red-600 font-bold hover:bg-red-50"><Trash2 size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></button>
        </>
      ) : (
        <>
          {kind === "brands" && (pendingLogo?.id === c._id
            ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={pendingLogo!.preview} alt="" className="h-10 w-14 shrink-0 rounded-lg border object-contain bg-white" />
            : c.logo
              ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={c.logo} alt="" className="h-10 w-14 shrink-0 rounded-lg border object-contain bg-white" />
              : <span className="grid h-10 w-14 shrink-0 place-items-center rounded-lg bg-purple-50 text-xs font-black text-purple-700">{String(c.name || "?").slice(0, 2).toUpperCase()}</span>)}
          <b className="flex-1 min-w-[100px] break-words">{c.name}</b>
          {c.slug && <span className="text-slate-400 text-xs break-all">{c.slug}</span>}
          {kind === "brands" && (
            <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">
              <Upload size={15} strokeWidth={2.4} aria-hidden="true" />{L("লোগো", "Logo")}
              <input type="file" accept="image/*" className="sr-only absolute opacity-0 pointer-events-none" aria-label={L(`${c.name} লোগো ছবি বাছুন`, `Choose logo picture for ${c.name}`)}
                onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; pickLogo(c, f); }} />
            </label>
          )}
          {kind === "brands" && c.logo && (
            <button onClick={() => removeLogo(c)} aria-label={L(`${c.name} লোগো মুছুন`, `Remove ${c.name} logo`)}
              className="inline-flex min-h-[40px] items-center rounded-full bg-red-50 px-3 py-1.5 text-xs font-bold text-red-600">{L("লোগো মুছুন", "Remove logo")}</button>
          )}
          <button onClick={() => { setEditId(c._id); setEditName(c.name); }}
            aria-label={L(`${c.name} নাম বদলান`, `Rename ${c.name}`)}
            className="grid h-10 w-10 place-items-center bg-purple-50 text-purple-700 font-bold rounded-full text-xs"><Pencil size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></button>
          <button onClick={() => patch(kind, c._id, { isActive: !c.isActive })} aria-pressed={!!c.isActive}
            className={`inline-flex min-h-[40px] items-center rounded-full px-3 font-bold ${c.isActive ? "bg-green-50 text-green-700" : "bg-slate-100 text-slate-500"}`}>
            {c.isActive ? t("cats.active") : t("cats.inactive")}</button>
          <button onClick={() => deactivate(kind, c)}
              aria-label={c.isActive ? L(`${c.name} বন্ধ করুন`, `Deactivate ${c.name}`) : L(`${c.name} মুছুন`, `Delete ${c.name}`)}
              className="grid h-11 w-11 place-items-center rounded-full text-red-600 font-bold hover:bg-red-50"><Trash2 size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></button>
        </>
      )}
    </div>
  );
  const input = "min-h-[44px] border rounded-xl px-3 py-2.5 outline-none focus:border-purple-500 bg-white flex-1 min-w-0";
  return (
    <div>
      <h1 className="text-2xl sm:text-3xl font-black mb-4"><LayoutGrid size={26} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px] text-purple-700" />{t("cats.title")}</h1>
      {msg && <p role="status" className="bg-purple-50 text-purple-800 rounded-xl p-3 mb-3 text-sm break-words">{msg}</p>}
      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <Reveal>
          <div className="bg-white rounded-3xl shadow-sm p-4">
            <h2 className="font-black mb-3"><LayoutGrid size={18} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px] text-purple-700" />{t("cats.categories", { count: cats?.length || 0 })}</h2>
            <form className="flex gap-2 mb-3" onSubmit={e => { e.preventDefault(); if (!name.trim()) return; api("/api/admin/categories", { method: "POST", body: JSON.stringify({ name: name.trim() }) }).then(() => { setName(""); load(); }).catch(err => setMsg(err.message)); }}>
              <input required value={name} aria-label={t("cats.newCategory")} onChange={e => setName(e.target.value)} placeholder={t("cats.newCategory")} className={input} />
              <button className="inline-flex min-h-[44px] items-center grad text-white font-bold px-4 rounded-xl shrink-0 whitespace-nowrap"><Plus size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("cats.add")}</button>
            </form>
            {cats === null && <div className="h-32 animate-pulse bg-slate-50 rounded-2xl" />}
            <div className="max-h-[520px] overflow-auto">{(cats || []).map(c => row("categories", c))}</div>
            {cats?.length === 0 && <p className="text-center text-slate-400 py-6">{L("কোনো ক্যাটাগরি নেই", "No categories")}</p>}
          </div>
        </Reveal>
        <Reveal delay={0.08}>
          <div className="bg-white rounded-3xl shadow-sm p-4">
            <h2 className="font-black mb-3"><Tag size={18} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px] text-purple-700" />{t("cats.brands", { count: brands?.length || 0 })}</h2>
            <form className="flex gap-2 mb-3" onSubmit={e => { e.preventDefault(); if (!brand.trim()) return; api("/api/admin/brands", { method: "POST", body: JSON.stringify({ name: brand.trim() }) }).then(() => { setBrand(""); load(); }).catch(err => setMsg(err.message)); }}>
              <input required value={brand} aria-label={t("cats.newBrand")} onChange={e => setBrand(e.target.value)} placeholder={t("cats.newBrand")} className={input} />
              <button className="inline-flex min-h-[44px] items-center grad text-white font-bold px-4 rounded-xl shrink-0 whitespace-nowrap"><Plus size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{t("cats.add")}</button>
            </form>
            <p className="mb-3 text-xs text-slate-500">{L("প্রতিটা ব্র্যান্ডের পাশে “লোগো” চাপ দিয়ে ছবি upload করো — দোকানে ওই ছবিটাই দেখাবে।", "Tap “Logo” beside a brand to upload its picture — the shop will show that picture.")}</p>
            {pendingLogo && (
              <div className="mb-3 flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={pendingLogo.preview} alt="" className="h-14 w-20 rounded-xl border bg-white object-contain" />
                <b className="min-w-0 flex-1 break-words text-sm">{pendingLogo.name}</b>
                <button onClick={saveLogo} disabled={logoBusy} className="grad rounded-xl px-4 py-2.5 font-bold text-white disabled:opacity-60">
                  {logoBusy ? L("Save হচ্ছে…", "Saving…") : L("লোগো Save করো", "Save logo")}
                </button>
                <button onClick={() => { URL.revokeObjectURL(pendingLogo.preview); setPendingLogo(null); }} disabled={logoBusy}
                  className="rounded-xl bg-white px-4 py-2.5 font-bold text-slate-600">{L("বাতিল", "Cancel")}</button>
              </div>
            )}
            {brands === null && <div className="h-32 animate-pulse bg-slate-50 rounded-2xl" />}
            <div className="max-h-[520px] overflow-auto">{(brands || []).map(b => row("brands", b))}</div>
            {brands?.length === 0 && <p className="text-center text-slate-400 py-6">{L("কোনো ব্র্যান্ড নেই", "No brands")}</p>}
          </div>
        </Reveal>
      </div>
    </div>
  );
}
