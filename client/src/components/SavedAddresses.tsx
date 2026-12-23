"use client";
// King: saved delivery info — multiple addresses per customer.
// Checkout-e select, profile-e add/edit/delete/default manage.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { Save, CircleCheck, MapPin, Plus, Home, Building2, Pencil, NotebookPen, Trash2, Star } from "lucide-react";

export type SavedAddress = {
  _id: string; label?: string; fullName?: string; phone?: string; email?: string;
  area?: string; details?: string; address?: string; instructions?: string; isDefault?: boolean;
};
export const addressToForm = (a: SavedAddress) => ({
  fullName: a.fullName || "", phone: a.phone || "", email: a.email || "",
  area: a.area || "", details: a.details || a.address || "", instructions: a.instructions || "",
});
export const sortAddresses = (list: SavedAddress[]) =>
  [...(list || [])].sort((x, y) => Number(!!y.isDefault) - Number(!!x.isDefault));

export function SavedAddressPicker({ addresses, selectedId, onSelect, onNew, onDelete, onMakeDefault }: {
  addresses: SavedAddress[]; selectedId: string;
  onSelect: (a: SavedAddress) => void; onNew: () => void;
  onDelete: (a: SavedAddress) => void; onMakeDefault: (a: SavedAddress) => void;
}) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  if (!addresses.length) return (
    <div className="border-2 border-dashed border-purple-300 bg-purple-50 rounded-2xl p-3 space-y-1">
      <p className="text-sm font-black flex items-center gap-1.5"><Save size={15} className="text-purple-700" aria-hidden="true" />{L("Save করা তথ্য (একাধিক রাখা যায়)", "Saved info (keep multiple)")}</p>
      <p className="text-xs text-slate-600">{L("নিচে নাম/মোবাইল/ঠিকানা লিখে অর্ডার দিলেই তথ্য save থাকবে — পরের অর্ডারে এখান থেকে বেছে নিতে পারবেন। আরো তথ্য যোগ করতে প্রোফাইল পেজে যান।", "Fill name/mobile/address below and order — it saves here for next time. Add more from your Profile page.")}</p>
    </div>
  );
  return (
    <div className="space-y-2">
      <p className="text-sm font-black flex items-center gap-1.5"><Save size={15} className="text-purple-700" aria-hidden="true" />{L("Save করা তথ্য — একটা বেছে নিন", "Saved info — choose one")}</p>
      <div className="grid sm:grid-cols-2 gap-2">
        {sortAddresses(addresses).map(a => (
          <div key={a._id}
            className={`border-2 rounded-2xl p-3 text-left min-w-0 ${selectedId === a._id ? "border-purple-600 bg-purple-50" : "border-slate-200 bg-white"}`}>
            <button type="button" onClick={() => onSelect(a)} className="w-full text-left min-w-0">
              <span className="font-black text-sm flex flex-wrap items-center gap-1.5">
                {selectedId === a._id ? <CircleCheck size={16} className="text-green-600" aria-hidden="true" /> : <MapPin size={16} className="text-purple-600" aria-hidden="true" />} {a.label || L("ঠিকানা", "Address")}
                {a.isDefault && <span className="text-[11px] bg-green-100 text-green-700 px-2 py-0.5 rounded-full">{L("ডিফল্ট", "Default")}</span>}
              </span>
              <span className="block text-sm font-bold mt-1 break-words">{a.fullName} • {a.phone}</span>
              <span className="block text-xs text-slate-500 break-words">{a.area} — {a.details || a.address}</span>
              {a.email && <span className="block text-xs text-slate-500 break-all">{a.email}</span>}
            </button>
            <span className="flex flex-wrap gap-2 mt-2 text-xs font-bold">
              {!a.isDefault && (
                <button type="button" onClick={() => onMakeDefault(a)} className="text-purple-700 underline inline-flex items-center gap-1">
                  <Star size={12} aria-hidden="true" />{L("ডিফল্ট করুন", "Make default")}
                </button>)}
              <button type="button" onClick={() => onDelete(a)} className="text-red-600 underline inline-flex items-center gap-1">
                <Trash2 size={12} aria-hidden="true" />{L("মুছুন", "Delete")}
              </button>
            </span>
          </div>
        ))}
        <button type="button" onClick={onNew}
          className={`border-2 border-dashed rounded-2xl p-3 font-black text-sm min-h-[76px] ${!selectedId ? "border-purple-600 bg-purple-50 text-purple-700" : "border-slate-300 text-slate-600"}`}>
          <span className="inline-flex items-center gap-1.5"><Plus size={16} aria-hidden="true" />{L("নতুন তথ্য যোগ করুন", "Add new info")}</span>
        </button>
      </div>
      <p className="text-xs text-slate-500">
        {L("নিচের তথ্য বদলে অর্ডার দিলে save করা তথ্যও update হয়ে যাবে।", "Edit the info below and order — the saved info updates too.")}
      </p>
    </div>
  );
}


// King: label/area chip pickers — no overlay list, no free-text area.
export const LABELS = ["Home", "Office", "Other"];
export const AREAS = ["Halishahar L Block", "Halishahar", "Other Area"];
export function LabelChips({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const isOther = value !== "Home" && value !== "Office";
  const chip = (active: boolean) =>
    `text-sm font-black px-4 py-2 rounded-full border-2 min-h-[44px] inline-flex items-center gap-1.5 ${active ? "border-purple-600 bg-purple-600 text-white" : "border-slate-200 bg-white text-slate-600"}`;
  return (
    <div className="min-w-0 space-y-2">
      <p className="text-xs font-bold text-slate-500">{L("তথ্যের নাম", "Info label")}</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label={L("তথ্যের নাম", "Info label")}>
        <button type="button" aria-pressed={value === "Home"} onClick={() => onChange("Home")} className={chip(value === "Home")}><Home size={15} aria-hidden="true" />{L("বাসা", "Home")}</button>
        <button type="button" aria-pressed={value === "Office"} onClick={() => onChange("Office")} className={chip(value === "Office")}><Building2 size={15} aria-hidden="true" />{L("অফিস", "Office")}</button>
        <button type="button" aria-pressed={isOther} onClick={() => onChange("Other")} className={chip(isOther)}><MapPin size={15} aria-hidden="true" />{L("অন্য", "Other")}</button>
      </div>
      {isOther && (
        <input placeholder={L("নিজের নাম লিখুন (যেমন: মামার বাসা)", "Custom name (e.g. Uncle's house)")}
          value={value === "Other" ? "" : value}
          onChange={e => onChange(e.target.value.trim() ? e.target.value : "Other")}
          className="w-full border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white min-w-0" />
      )}
    </div>
  );
}
export function AreaChips({ value, onChange, showCharge }: { value: string; onChange: (v: string) => void; showCharge?: boolean }) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const label = (a: string) => a === "Halishahar L Block"
    ? L("হালিশহর এল ব্লক", a) + (showCharge ? L(" • ডেলিভারি ফ্রি", " • Free delivery") : "")
    : a === "Halishahar" ? L("হালিশহর", a) + (showCharge ? L(" • ডেলিভারি ৳৪০", " • Delivery ৳40") : "")
    : L("অন্য এলাকা", a) + (showCharge ? L(" • ডেলিভারি ৳৬০", " • Delivery ৳60") : "");
  return (
    <div className="min-w-0 space-y-2">
      <p className="text-xs font-bold text-slate-500">{L("এলাকা *", "Area *")}</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label={L("এলাকা", "Area")}>
        {AREAS.map(a => (
          <button type="button" key={a} aria-pressed={value === a} onClick={() => onChange(a)}
            className={`text-sm font-black px-3.5 py-2 rounded-full border-2 min-h-[44px] ${value === a ? "border-purple-600 bg-purple-600 text-white" : "border-slate-200 bg-white text-slate-600"}`}>{label(a)}</button>
        ))}
      </div>
      {value && !AREAS.includes(value) && (
        <p className="text-xs text-amber-600">{L(`আগের এলাকা: ${value} — উপরে থেকে বেছে নিন`, `Previous area: ${value} — choose above`)}</p>
      )}
    </div>
  );
}

const EMPTY = { label: "Home", fullName: "", phone: "", email: "", area: "", details: "", instructions: "", isDefault: false };

export function AddressBookManager() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [form, setForm] = useState({ ...EMPTY });
  const [editingId, setEditingId] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const input = "w-full border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white min-w-0";

  useEffect(() => {
    api("/api/addresses").then(d => setAddresses(d.addresses || [])).catch(() => {});
  }, []);
  const set = (k: string) => (e: any) =>
    setForm({ ...form, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  function startAdd() { setEditingId(""); setForm({ ...EMPTY, isDefault: addresses.length === 0 }); setShowForm(true); setMsg(""); }
  function startEdit(a: SavedAddress) {
    setEditingId(a._id);
    setForm({ label: a.label || "Home", ...addressToForm(a), isDefault: !!a.isDefault });
    setShowForm(true); setMsg("");
  }
  async function save(e: any) {
    e.preventDefault();
    if (!AREAS.includes(form.area)) { setMsg(L("এলাকা বেছে নিন — হালিশহর এল ব্লক / হালিশহর / অন্য এলাকা", "Choose an area — Halishahar L Block / Halishahar / Other Area")); return; }
    setBusy(true); setMsg("");
    try {
      const d = editingId
        ? await api(`/api/addresses/${editingId}`, { method: "PATCH", body: JSON.stringify(form) })
        : await api("/api/addresses", { method: "POST", body: JSON.stringify(form) });
      setAddresses(d.addresses || []);
      setShowForm(false); setEditingId("");
      setMsg(L("তথ্য save হয়েছে", "Info saved"));
    } catch (err: any) { setMsg(err.message); }
    setBusy(false);
  }
  async function remove(a: SavedAddress) {
    if (!confirm(L("এই save করা তথ্য মুছবেন?", "Delete this saved info?"))) return;
    try {
      const d = await api(`/api/addresses/${a._id}`, { method: "DELETE" });
      setAddresses(d.addresses || []);
      if (editingId === a._id) { setShowForm(false); setEditingId(""); }
    } catch (err: any) { setMsg(err.message); }
  }
  async function makeDefault(a: SavedAddress) {
    try {
      const d = await api(`/api/addresses/${a._id}`, { method: "PATCH", body: JSON.stringify({ isDefault: true }) });
      setAddresses(d.addresses || []);
    } catch (err: any) { setMsg(err.message); }
  }

  return (
    <div className="bg-white rounded-3xl shadow-sm p-5 sm:p-6 mt-5 text-left">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-black text-lg flex items-center gap-2"><Save size={19} className="text-purple-700" aria-hidden="true" />{L("আমার save করা ডেলিভারির তথ্য", "My Saved Delivery Info")}</h2>
        <button type="button" onClick={startAdd} className="grad text-white font-black px-4 py-2 rounded-full text-sm inline-flex items-center gap-1.5">
          <Plus size={15} aria-hidden="true" />{L("নতুন যোগ করুন", "Add New")}
        </button>
      </div>
      <p className="text-sm text-slate-500 mt-1">
        {L("একাধিক নাম/ঠিকানা save রাখুন — অর্ডারের সময় বেছে নিলেই হবে, আবার লিখতে হবে না।",
           "Save multiple names/addresses — just choose one at order time, no typing again.")}
      </p>
      {msg && <p className="text-sm bg-purple-50 text-purple-800 rounded-xl p-3 mt-3">{msg}</p>}
      {!addresses.length && !showForm && (
        <p className="text-sm text-slate-500 mt-4">{L("এখনো কোনো তথ্য save নেই। অর্ডার দিলে তথ্য নিজে থেকেই save হবে।", "No saved info yet. It saves automatically when you order.")}</p>
      )}
      <div className="grid sm:grid-cols-2 gap-3 mt-4">
        {sortAddresses(addresses).map(a => (
          <div key={a._id} className="border-2 border-slate-200 rounded-2xl p-3 min-w-0">
            <p className="font-black text-sm flex flex-wrap items-center gap-1.5">
              <MapPin size={15} className="text-purple-600" aria-hidden="true" />{a.label || L("ঠিকানা", "Address")}
              {a.isDefault && <span className="text-[11px] bg-green-100 text-green-700 px-2 py-0.5 rounded-full">{L("ডিফল্ট", "Default")}</span>}
            </p>
            <p className="text-sm font-bold mt-1 break-words">{a.fullName} • {a.phone}</p>
            <p className="text-xs text-slate-500 break-words">{a.area} — {a.details || a.address}</p>
            {a.email && <p className="text-xs text-slate-500 break-all">{a.email}</p>}
            {a.instructions && <p className="text-xs text-slate-500 break-words flex items-start gap-1"><NotebookPen size={12} className="shrink-0 mt-0.5" aria-hidden="true" />{a.instructions}</p>}
            <div className="flex flex-wrap gap-3 mt-2 text-xs font-bold">
              <button type="button" onClick={() => startEdit(a)} className="text-purple-700 underline inline-flex items-center gap-1"><Pencil size={12} aria-hidden="true" />{L("বদলান", "Edit")}</button>
              {!a.isDefault && <button type="button" onClick={() => makeDefault(a)} className="text-purple-700 underline inline-flex items-center gap-1"><Star size={12} aria-hidden="true" />{L("ডিফল্ট করুন", "Make default")}</button>}
              <button type="button" onClick={() => remove(a)} className="text-red-600 underline inline-flex items-center gap-1"><Trash2 size={12} aria-hidden="true" />{L("মুছুন", "Delete")}</button>
            </div>
          </div>
        ))}
      </div>
      {showForm && (
        <form onSubmit={save} className="mt-5 border-t pt-4 space-y-3">
          <h3 className="font-black flex items-center gap-2">{editingId ? <><Pencil size={17} className="text-purple-700" aria-hidden="true" />{L("তথ্য বদলান", "Edit Info")}</> : <><Plus size={17} className="text-purple-700" aria-hidden="true" />{L("নতুন তথ্য", "New Info")}</>}</h3>
          <div className="grid sm:grid-cols-2 gap-3">
            <LabelChips value={form.label} onChange={v => setForm({ ...form, label: v })} />
            <input required minLength={2} placeholder={L("পুরো নাম *", "Full name *")} value={form.fullName} onChange={set("fullName")} className={input} />
            <input required type="tel" inputMode="tel" minLength={11} maxLength={14} pattern="[0-9+\- ]{11,14}" title="01XXXXXXXXX" placeholder={L("মোবাইল নম্বর *", "Mobile number *")} value={form.phone} onChange={set("phone")} className={input} />
            <input type="email" inputMode="email" placeholder={L("ইমেইল (ঐচ্ছিক)", "Email (optional)")} value={form.email} onChange={set("email")} className={input} />
            <AreaChips value={form.area} onChange={v => setForm({ ...form, area: v })} />
            <input placeholder={L("ডেলিভারির নির্দেশনা (ঐচ্ছিক)", "Delivery note (optional)")} value={form.instructions} onChange={set("instructions")} className={input} />
          </div>
          <textarea required minLength={5} placeholder={L("বাসা, রাস্তা, ফ্ল্যাট — পুরো ঠিকানা *", "House, road, flat — full address *")} value={form.details} onChange={set("details")} className={input} rows={2} />
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={form.isDefault} onChange={set("isDefault")} className="w-4 h-4 accent-purple-700" />
            {L("এটাই ডিফল্ট তথ্য (অর্ডারে আগে আসবে)", "Make this the default (comes first at checkout)")}
          </label>
          <div className="flex flex-wrap gap-2">
            <button disabled={busy} className="grad text-white font-black px-6 py-2.5 rounded-full disabled:opacity-40 inline-flex items-center gap-2">
              <Save size={16} aria-hidden="true" />{busy ? L("Save হচ্ছে...", "Saving...") : L("Save করুন", "Save")}
            </button>
            <button type="button" onClick={() => { setShowForm(false); setEditingId(""); }} className="border-2 border-slate-200 font-bold px-6 py-2.5 rounded-full">
              {L("বাতিল", "Cancel")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
