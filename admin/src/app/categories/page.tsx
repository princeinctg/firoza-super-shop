"use client";
import { useEffect, useState } from "react";
import { Reveal } from "@/components/Shell";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
export default function AdminCategories() {
  const { t } = useLang();
  const [cats, setCats] = useState<any[]>([]);
  const [brands, setBrands] = useState<any[]>([]);
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [msg, setMsg] = useState("");
  const load = () => {
    api("/api/admin/categories").then(d => setCats(d.data)).catch(e => setMsg(e.message));
    api("/api/admin/brands").then(d => setBrands(d.data)).catch(() => {});
  };
  useEffect(load, []);
  const input = "border rounded-xl px-3 py-2.5 outline-none focus:border-purple-500 bg-white flex-1 min-w-0";
  return (
    <div>
      <h1 className="text-2xl sm:text-3xl font-black mb-4">{t("cats.title")}</h1>
      {msg && <p className="bg-purple-50 text-purple-800 rounded-xl p-3 mb-3 text-sm">{msg}</p>}
      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <Reveal>
          <div className="bg-white rounded-3xl shadow-sm p-4">
            <h2 className="font-black mb-3">{t("cats.categories", { count: cats.length })}</h2>
            <form className="flex gap-2 mb-3" onSubmit={e => { e.preventDefault(); api("/api/admin/categories", { method: "POST", body: JSON.stringify({ name }) }).then(() => { setName(""); load(); }).catch(err => setMsg(err.message)); }}>
              <input required value={name} onChange={e => setName(e.target.value)} placeholder={t("cats.newCategory")} className={input} />
              <button className="grad text-white font-bold px-4 rounded-xl shrink-0 whitespace-nowrap">{t("cats.add")}</button>
            </form>
            <div className="space-y-1 max-h-[520px] overflow-auto">
              {cats.map(c => (
                <div key={c._id} className="flex items-center gap-2 py-2 border-b last:border-0 text-sm">
                  <span>{c.icon || "🛍️"}</span><b className="flex-1">{c.name}</b>
                  <span className="text-slate-400 text-xs">{c.slug}</span>
                  <button onClick={() => api(`/api/admin/categories/${c._id}`, { method: "PATCH", body: JSON.stringify({ isActive: !c.isActive }) }).then(load)}
                    className={`font-bold px-2 ${c.isActive ? "text-green-600" : "text-slate-400"}`}>{c.isActive ? t("cats.active") : t("cats.inactive")}</button>
                </div>
              ))}
            </div>
          </div>
        </Reveal>
        <Reveal delay={0.08}>
          <div className="bg-white rounded-3xl shadow-sm p-4">
            <h2 className="font-black mb-3">{t("cats.brands", { count: brands.length })}</h2>
            <form className="flex gap-2 mb-3" onSubmit={e => { e.preventDefault(); api("/api/admin/brands", { method: "POST", body: JSON.stringify({ name: brand }) }).then(() => { setBrand(""); load(); }).catch(err => setMsg(err.message)); }}>
              <input required value={brand} onChange={e => setBrand(e.target.value)} placeholder={t("cats.newBrand")} className={input} />
              <button className="grad text-white font-bold px-4 rounded-xl shrink-0 whitespace-nowrap">{t("cats.add")}</button>
            </form>
            <div className="flex flex-wrap gap-2">
              {brands.map(b => <span key={b._id} className="bg-purple-50 text-purple-800 font-bold text-sm px-3 py-1.5 rounded-full">{b.name}</span>)}
            </div>
          </div>
        </Reveal>
      </div>
    </div>
  );
}
