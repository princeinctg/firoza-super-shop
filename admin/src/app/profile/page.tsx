"use client";
import { Camera, Plus, Save, Trash2, UserRound,
  ImagePlus, LockKeyhole, Mail, MapPin, MessageCircle, Smartphone, Star, Tag, TriangleAlert, PenLine,
} from "lucide-react";
// King: admin panel e profile deta parbe — custom profile system.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { optimizedImage, compressUpload } from "@/lib/image";
import { Reveal } from "@/components/Shell";
import { api, storeStaffSession } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import FaceVerify from "@/components/FaceVerify";
import { isReservedName, normalizeReservedName } from "@/lib/reserved-name";

type Field = { label: string; value: string };

export default function AdminProfile() {
  const { lang } = useLang();
  const bn = lang === "bn";
  const L = (b: string, e: string) => (bn ? b : e);
  const [me, setMe] = useState<any>(null);
  const [name, setName] = useState(""); const [title, setTitle] = useState("");
  const [bio, setBio] = useState(""); const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState(""); const [address, setAddress] = useState("");
  const [fields, setFields] = useState<Field[]>([]);
  const [email, setEmail] = useState(""); const [curPass, setCurPass] = useState("");
  const [emailCode, setEmailCode] = useState(""); const [emailToken, setEmailToken] = useState("");
  const [newEmailCode, setNewEmailCode] = useState(""); const [newEmailToken, setNewEmailToken] = useState("");
  const [faceProof, setFaceProof] = useState<any>(null);
  const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);

  function fill(u: any) {
    setMe(u); setName(u.name || ""); setTitle(u.title || ""); setBio(u.bio || "");
    setPhone(u.phone || ""); setWhatsapp(u.whatsapp || ""); setAddress(u.profileAddress || "");
    setFields(Array.isArray(u.customFields) ? u.customFields : []); setEmail(u.email || "");
  }
  useEffect(() => { api("/api/auth/me").then(d => fill(d.user)).catch(e => setMsg(e.message)); }, []);

  async function uploadPic(file?: File | null) {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setMsg(L("শুধু ছবি আপলোড করুন", "Upload an image only")); return; }
    if (file.size > 4 * 1024 * 1024) { setMsg(L("ছবি ৪MB-এর বেশি", "Image larger than 4MB")); return; }
    setBusy(true); setMsg("");
    try {
      const dataUrl: string = await compressUpload(file, 384, 180_000);
      const d = await api("/api/auth/profile/picture", { method: "POST", body: JSON.stringify({ dataUrl }) });
      setMe(d.user); setMsg(L("প্রোফাইল ছবি সেভ হয়েছে", "Profile picture saved"));
    } catch (e: any) { setMsg(e.message); }
    setBusy(false);
  }
  async function removePic() {
    if (!confirm(L("প্রোফাইল ছবি মুছে ফেলবেন?", "Remove profile picture?"))) return;
    setBusy(true);
    try { const d = await api("/api/auth/profile/picture", { method: "DELETE" }); setMe(d.user); setMsg(L("ছবি মুছে ফেলা হয়েছে", "Picture removed")); }
    catch (e: any) { setMsg(e.message); }
    setBusy(false);
  }
  async function save() {
    if (isReservedName(name) && normalizeReservedName(name) !== normalizeReservedName(me?.name)) {
      setMsg(L("এই নাম ব্যবহার হবে না, আসল নাম ব্যবহার করুন।", "This name cannot be used, please use your real name.")); return;
    }
    setBusy(true); setMsg("");
    try {
      const body: any = { name, title, bio, phone, whatsapp, profileAddress: address, customFields: fields };
      if (email.trim().toLowerCase() !== (me?.email || "")) {
        body.email = email; body.currentPassword = curPass;
        body.confirmationToken = emailToken; body.confirmCode = emailCode;
        body.newEmailToken = newEmailToken; body.newEmailCode = newEmailCode;
        if (faceProof) Object.assign(body, faceProof);
      }
      const d = await api("/api/auth/profile", { method: "PATCH", body: JSON.stringify(body) });
      storeStaffSession(d); // email change returns a fresh token pair
      fill(d.user); setCurPass(""); setEmailCode(""); setEmailToken(""); setNewEmailCode(""); setNewEmailToken(""); setFaceProof(null);
      setMsg(L("প্রোফাইল সেভ হয়েছে — সব জায়গায় এখন এই তথ্য দেখাবে", "Profile saved — shown everywhere now")
        + (body.email ? L("। নতুন ইমেইল দিয়ে লগইন হবে, অন্য ডিভাইস থেকে লগআউট হয়ে গেছে।", ". Login now uses the new email; other devices are logged out.") : ""));
    } catch (e: any) { setMsg(e.message); }
    setBusy(false);
  }

  const input = "w-full min-h-[44px] border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white min-w-0";
  const label = "block text-sm font-black mb-1.5";
  if (!me) return <div className="max-w-2xl mx-auto bg-white rounded-3xl p-8 text-center">{msg || L("লোড হচ্ছে…", "Loading…")}</div>;

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <Reveal>
        <h1 className="text-2xl sm:text-3xl font-black flex items-center gap-2"><UserRound aria-hidden="true" /> {L("আমার প্রোফাইল", "My Profile")}</h1>
        <p className="text-sm text-slate-500 mt-2">{L("নিজের মতো করে প্রোফাইল সাজান — ছবি, নাম, পদবি, নিজের তথ্য। সেভ করলেই ড্যাশবোর্ড ও মেনুতে দেখাবে।",
          "Make the profile your own — picture, name, title, your own fields. Saving shows it on the dashboard and menu.")}</p>
      </Reveal>

      {/* live preview card */}
      <Reveal>
        <div className="relative overflow-hidden grad text-white rounded-[2rem] shadow-xl p-5 sm:p-7">
          <div aria-hidden className="absolute -right-10 -top-10 w-44 h-44 rounded-full bg-white/20" />
          <div className="relative flex flex-wrap items-center gap-4">
            {me.avatar
              ? <img decoding="async" loading="lazy" src={optimizedImage(me.avatar, 192)} alt="" className="w-24 h-24 rounded-full object-cover border-4 border-white/70 shadow" />
              : <span className="w-24 h-24 rounded-full bg-white/25 border-4 border-white/70 font-black text-4xl flex items-center justify-center">{String(name || "A")[0]?.toUpperCase()}</span>}
            <div className="min-w-0 flex-1">
              <h2 className="text-2xl font-black break-words">{name || "—"}</h2>
              <p className="font-bold opacity-95 break-words">{title || L("অ্যাডমিন", "Admin")} • {me.role}</p>
              {bio && <p className="text-sm mt-1 opacity-95 break-words">{bio}</p>}
              <p className="text-sm mt-1 break-all"><Mail size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{email}{phone ? <> • <Smartphone size={15} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{phone}</> : ""}</p>
            </div>
          </div>
          {fields.filter(f => f.label && f.value).length > 0 && (
            <div className="relative flex flex-wrap gap-2 mt-4">
              {fields.filter(f => f.label && f.value).map((f, i) => (
                <span key={i} className="bg-white/20 font-bold px-3 py-1.5 rounded-full text-sm break-words">{f.label}: {f.value}</span>
              ))}
            </div>
          )}
        </div>
      </Reveal>

      <Reveal>
        <div className="bg-white rounded-3xl shadow-sm p-5 space-y-4">
          <h2 className="font-black text-lg"><Camera size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("প্রোফাইল ছবি", "Profile Picture")}</h2>
          <input ref={fileRef} type="file" accept="image/*" className="sr-only absolute opacity-0 pointer-events-none" onChange={e => { uploadPic(e.target.files?.[0]); e.target.value = ""; }} />
          <input ref={camRef} type="file" accept="image/*" capture="environment" className="sr-only absolute opacity-0 pointer-events-none" onChange={e => { uploadPic(e.target.files?.[0]); e.target.value = ""; }} />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="grad text-white font-black px-5 py-2.5 rounded-full disabled:opacity-40"><ImagePlus size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("ছবি আপলোড", "Upload picture")}</button>
            <button type="button" disabled={busy} onClick={() => camRef.current?.click()} className="border-2 border-purple-200 text-purple-700 font-black px-5 py-2.5 rounded-full disabled:opacity-40 flex items-center gap-1.5"><Camera size={17} /> {L("ক্যামেরা", "Camera")}</button>
            {me.avatar && <button type="button" disabled={busy} onClick={removePic} className="border-2 border-red-200 text-red-600 font-black px-5 py-2.5 rounded-full disabled:opacity-40"><Trash2 size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("ছবি মুছুন", "Remove")}</button>}
          </div>

          <div><label className={label} htmlFor="profile-name"><UserRound size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("নাম", "Name")}</label>
            <input id="profile-name" aria-label={L("নাম", "Name")} value={name} onChange={e => setName(e.target.value)} className={input} placeholder={L("যেমন Zakaria Islam Farhan", "e.g. Zakaria Islam Farhan")} /></div>
          <div><label className={label} htmlFor="profile-title"><Tag size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("পদবি", "Title")}</label>
            <input id="profile-title" aria-label={L("পদবি", "Title")} value={title} onChange={e => setTitle(e.target.value)} className={input} placeholder={L("যেমন মালিক / Owner", "e.g. Owner")} /></div>
          <div><label className={label} htmlFor="profile-bio"><PenLine size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("নিজের কথা (বায়ো)", "About (bio)")}</label>
            <textarea id="profile-bio" aria-label={L("নিজের কথা", "About you")} value={bio} onChange={e => setBio(e.target.value)} className={input} rows={3} placeholder={L("নিজের সম্পর্কে দুই লাইন…", "Two lines about yourself…")} /></div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div><label className={label} htmlFor="profile-phone"><Smartphone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("মোবাইল নম্বর", "Mobile number")}</label>
              <input id="profile-phone" aria-label={L("মোবাইল নম্বর", "Mobile number")} value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" className={input} placeholder="01XXXXXXXXX" /></div>
            <div><label className={label} htmlFor="profile-whatsapp"><MessageCircle size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> WhatsApp</label>
              <input id="profile-whatsapp" aria-label={"WhatsApp"} value={whatsapp} onChange={e => setWhatsapp(e.target.value)} inputMode="tel" className={input} placeholder="01XXXXXXXXX" /></div>
          </div>
          <div><label className={label} htmlFor="profile-address"><MapPin size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("ঠিকানা", "Address")}</label>
            <input id="profile-address" aria-label={L("ঠিকানা", "Address")} value={address} onChange={e => setAddress(e.target.value)} className={input} placeholder={L("যেমন হালিশহর এল ব্লক, চট্টগ্রাম", "e.g. Halishahar L Block, Chattogram")} /></div>

          <div className="border-t pt-4">
            <h3 className="font-black"><Star size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("নিজের তথ্য যোগ করুন", "Add your own fields")}</h3>
            <p className="text-sm text-slate-500 mt-1">{L("যা খুশি যোগ করুন — দোকানের সময়, বিকাশ নম্বর, ফেসবুক পেজ… সর্বোচ্চ ১০টা।",
              "Add anything — shop hours, bKash number, Facebook page… up to 10.")}</p>
            <div className="space-y-2 mt-3">
              {fields.map((f, i) => (
                <div key={i} className="flex gap-2 items-center">
                  <input value={f.label} onChange={e => setFields(fields.map((x, j) => j === i ? { ...x, label: e.target.value } : x))}
                    className="border rounded-xl px-3 py-2.5 w-32 sm:w-44 min-w-0 font-bold" aria-label={L("নাম", "Label")} placeholder={L("নাম", "Label")} />
                  <input value={f.value} onChange={e => setFields(fields.map((x, j) => j === i ? { ...x, value: e.target.value } : x))}
                    className="border rounded-xl px-3 py-2.5 flex-1 min-w-0" aria-label={L("মান", "Value")} placeholder={L("মান", "Value")} />
                  <button type="button" aria-label={L("মুছুন", "Delete")} onClick={() => setFields(fields.filter((_, j) => j !== i))}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-red-600 hover:bg-red-50"><Trash2 size={19} aria-hidden="true" /></button>
                </div>
              ))}
            </div>
            {fields.length < 10 && (
              <button type="button" onClick={() => setFields([...fields, { label: "", value: "" }])}
                className="mt-3 inline-flex min-h-[44px] border-2 border-purple-200 text-purple-700 font-black px-4 py-2 rounded-full items-center gap-1.5">
                <Plus size={17} /> {L("নতুন তথ্য যোগ", "Add field")}
              </button>
            )}
          </div>

          <div className="border-t pt-4 space-y-3">
            <div><label className={label} htmlFor="profile-email"><Mail size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("লগইন ইমেইল", "Login email")}</label>
              <input id="profile-email" aria-label={L("লগইন ইমেইল", "Login email")} value={email} onChange={e => setEmail(e.target.value)} inputMode="email" autoComplete="email" className={input} /></div>
            {email.trim().toLowerCase() !== (me.email || "") && (
              <>
                <p className="text-sm bg-amber-50 text-amber-800 rounded-xl p-3"><TriangleAlert size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("ইমেইল বদলাতে: বর্তমান পাসওয়ার্ড দিন — কোড পুরোনো ও নতুন দুই ইমেইলেই যাবে, দুই কোড বসিয়ে সেভ করুন। Face চালু থাকলে Face যাচাইও লাগবে।",
                  "To change email: enter current password — codes go to BOTH old and new email; enter both codes, then save. Face verification too if Face is on.")}</p>
                <input type="password" autoComplete="current-password" value={curPass} onChange={e => setCurPass(e.target.value)}
                  className={input} aria-label={L("বর্তমান পাসওয়ার্ড", "Current password")} placeholder={L("বর্তমান পাসওয়ার্ড", "Current password")} />
                <div className="flex flex-wrap gap-2 items-center">
                  <button type="button" disabled={busy || !curPass}
                    className="inline-flex min-h-[44px] items-center border-2 border-purple-300 text-purple-700 font-black px-5 py-2 rounded-full disabled:opacity-40"
                    onClick={async () => {
                      setBusy(true); setMsg("");
                      try {
                        const d = await api("/api/auth/security/confirm-code", { method: "POST",
                          body: JSON.stringify({ action: "change-email", currentPassword: curPass, newEmail: email.trim().toLowerCase() }) });
                        setEmailToken(d.confirmationToken || "");
                        setNewEmailToken(d.newEmailToken || "");
                        setMsg(L("কোড পুরোনো ও নতুন দুই ইমেইলেই পাঠানো হয়েছে — দুই কোড বসিয়ে সেভ করুন", "Codes sent to BOTH old and new email — enter both and save"));
                      } catch (e: any) { setMsg(e.message); }
                      setBusy(false);
                    }}>{L("দুই ইমেইলে কোড পাঠান", "Send codes to both emails")}</button>
                  <input value={emailCode} inputMode="numeric" autoComplete="one-time-code"
                    onChange={e => setEmailCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    className="min-h-[44px] border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white w-44 max-w-full"
                    aria-label={L("পুরোনো ইমেইলের কোড", "Old email code")} placeholder={L("পুরোনো ইমেইলের কোড", "Old email code")} />
                  <input value={newEmailCode} inputMode="numeric" autoComplete="one-time-code"
                    onChange={e => setNewEmailCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    className="min-h-[44px] border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white w-44 max-w-full"
                    aria-label={L("নতুন ইমেইলের কোড", "New email code")} placeholder={L("নতুন ইমেইলের কোড", "New email code")} />
                </div>
                {!!me.security?.faceEnabled && (
                  <div>
                    <p className="text-sm font-bold text-slate-600">{L("Face চালু আছে — ইমেইল বদলাতে Face যাচাই করুন:", "Face is on — verify your face to change email:")}</p>
                    {faceProof
                      ? <p className="text-sm font-black text-green-700 mt-1">{L("Face যাচাই হয়েছে — এখন সেভ করুন", "Face verified — now save")}</p>
                      : <FaceVerify mode="password-change" lang={lang} onProof={async proof => setFaceProof(proof)} />}
                  </div>
                )}
              </>
            )}
            <p className="text-sm text-slate-500"><LockKeyhole size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("পাসওয়ার্ড বদলাতে", "To change password")}{" "}
              <Link href="/settings" className="font-black text-purple-700">{L("সেটিংসে যান", "go to Settings")}</Link></p>
          </div>

          {msg && <p className="text-sm bg-purple-50 text-purple-800 rounded-xl p-3 break-words">{msg}</p>}
          <button type="button" disabled={busy || !name.trim()} onClick={save}
            className="grad text-white font-black px-7 py-3 rounded-full disabled:opacity-40 flex items-center gap-2">
            <Save size={18} /> {busy ? L("সেভ হচ্ছে…", "Saving…") : L("প্রোফাইল সেভ করুন", "Save profile")}
          </button>
        </div>
      </Reveal>
      {me.role === "admin" && (
        <Link href="/security" className="block bg-white rounded-3xl shadow-sm border border-slate-200/70 p-5 mt-5 font-black text-purple-700">
          {L("নিরাপত্তা সেটিংস — আলাদা পেজে খুলুন", "Security Settings — open separate page")} →
        </Link>
      )}

    </div>
  );
}
