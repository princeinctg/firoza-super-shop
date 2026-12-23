"use client";
// Master security settings (customer + admin only; server enforces 403 for
// operator/manager, this card then renders nothing). Everything optional,
// default off except new-device alerts. Face verification is provider-ready
// but NOT configured: consent is recorded, enrollment is refused honestly.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import FaceVerify from "@/components/FaceVerify";
import { Lock, KeyRound, Copy, ShieldCheck, ScanFace, Smartphone, ScrollText, Trash2, RefreshCw, Mail } from "lucide-react";

export default function SecuritySettings() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [data, setData] = useState<any>(null);
  const [hidden, setHidden] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmCode, setConfirmCode] = useState("");
  const [totpSetup, setTotpSetup] = useState<any>(null);
  const [totpCode, setTotpCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [faceConsent, setFaceConsent] = useState(false);

  const load = () => api("/api/auth/security")
    .then(d => { setData(d.data); setFaceConsent(!!d.data.faceConsentAt); })
    .catch(() => setHidden(true));
  useEffect(() => { load(); }, []);

  async function run(fn: () => Promise<any>, okMsg?: string) {
    if (busy) return;
    setBusy(true); setMsg("");
    try {
      const d = await fn();
      if (d?.recoveryCodes) setRecoveryCodes(d.recoveryCodes);
      if (d?.data) setData((prev: any) => ({ ...prev, ...d.data }));
      else await load();
      if (okMsg) setMsg(okMsg);
      return d;
    } catch (e: any) { setMsg(e.message); }
    finally { setBusy(false); }
  }
  const confirmBody = () => ({
    ...(confirmPassword ? { currentPassword: confirmPassword } : {}),
    ...(confirmCode ? { confirmCode } : {}),
  });
  const toggle = (key: string, value: boolean) =>
    run(() => api("/api/auth/security", { method: "PATCH",
      body: JSON.stringify({ [key]: value, ...confirmBody() }) }),
      L("সেভ হয়েছে", "Saved"));

  if (hidden) return null;
  if (!data) return <div className="bg-white rounded-3xl shadow-sm p-6 mt-6 animate-pulse h-32" />;
  const input = "w-full border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white min-w-0";
  const row = (title: string, sub: string, on: boolean, onChange: (v: boolean) => void, disabled = false) => (
    <div className="flex items-start justify-between gap-3 py-3 border-b border-slate-100 last:border-0">
      <div className="min-w-0">
        <p className="font-black">{title}</p>
        <p className="text-sm text-slate-500">{sub}</p>
      </div>
      <button type="button" role="switch" aria-checked={on} disabled={busy || disabled}
        onClick={() => onChange(!on)}
        className={`shrink-0 w-14 h-8 rounded-full p-1 transition disabled:opacity-40 ${on ? "bg-green-500" : "bg-slate-300"}`}>
        <span className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${on ? "translate-x-6" : ""}`} />
      </button>
    </div>
  );

  return (
    <section className="bg-white rounded-3xl shadow-sm p-6 mt-6 text-left max-w-2xl mx-auto w-full">
      <h2 className="text-xl font-black flex items-center gap-2"><Lock size={21} className="text-purple-700" aria-hidden="true" />{L("নিরাপত্তা সেটিংস", "Security Settings")}</h2>
      <p className="text-sm text-slate-500 mt-1">
        {L("সবই ঐচ্ছিক — নিজে চালু না করলে কিছুই চালু হবে না।", "Everything is optional — nothing turns on unless you enable it.")}
      </p>
      {msg && <p role="status" className="text-sm bg-purple-50 text-purple-800 rounded-xl p-3 mt-3 break-words">{msg}</p>}
      {recoveryCodes.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 mt-4">
          <p className="font-black flex items-start gap-2"><KeyRound size={18} className="shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />{L("রিকভারি কোড — এখনই সেভ করুন, আর দেখানো হবে না", "Recovery codes — save them now, they will not be shown again")}</p>
          <div className="grid grid-cols-2 gap-1 mt-2 font-mono text-sm">
            {recoveryCodes.map(c => <button type="button" key={c} title={L("কপি করতে ট্যাপ করুন", "Tap to copy")} onClick={() => navigator.clipboard?.writeText(c).then(() => setMsg(L("কোড কপি হয়েছে", "Code copied"))).catch(() => {})} className="bg-white rounded px-2 py-1 text-center select-all font-mono">{c}</button>)}
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" className="grad text-white text-sm font-black px-4 py-2 rounded-full inline-flex items-center gap-1.5"
              onClick={() => {
                const text = `Firoza Super Shop — Recovery Codes\n${recoveryCodes.join("\n")}\n${L("নিরাপদ জায়গায় রাখুন। প্রতিটি কোড একবারই ব্যবহার করা যাবে।", "Keep somewhere safe. Each code works once.")}`;
                const a = document.createElement("a");
                a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
                a.download = "firoza-recovery-codes.txt"; a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 4000);
                setMsg(L("ডাউনলোড হয়েছে", "Downloaded"));
              }}>{L("⬇ ডাউনলোড", "⬇ Download")}</button>
            <button type="button" className="border-2 border-purple-300 text-purple-700 text-sm font-black px-4 py-2 rounded-full inline-flex items-center gap-1.5"
              onClick={() => navigator.clipboard?.writeText(recoveryCodes.join("\n")).then(() => setMsg(L("সব কপি হয়েছে", "All copied"))).catch(() => {})}>
              <Copy size={15} aria-hidden="true" />{L("সব কপি", "Copy all")}
            </button>
            <button type="button" className="border-2 border-purple-300 text-purple-700 text-sm font-black px-4 py-2 rounded-full"
              onClick={() => { const text = recoveryCodes.join("\n");
                if (navigator.share) navigator.share({ title: "Firoza Recovery Codes", text }).catch(() => {});
                else navigator.clipboard?.writeText(text).then(() => setMsg(L("কপি হয়েছে", "Copied"))).catch(() => {}); }}>
              {L("শেয়ার", "Share")}
            </button>
          </div>
        </div>
      )}

      <div className="mt-2">
        {row(L("ইমেইল টু-স্টেপ যাচাই", "Email two-step verification"),
          data.hasEmail
            ? L("লগইনের সময় ইমেইলে ৬ সংখ্যার কোড যাবে।", "A 6-digit code is emailed at login.")
            : L("আগে অ্যাকাউন্টে ইমেইল যোগ করুন।", "Add an email to your account first."),
          !!data.email2faEnabled, v => toggle("email2faEnabled", v), !data.hasEmail && !data.email2faEnabled)}
        {row(L("অথেনটিকেটর অ্যাপ (TOTP)", "Authenticator app (TOTP)"),
          L("Google Authenticator জাতীয় অ্যাপের কোড দিয়ে লগইন যাচাই।", "Verify login with an authenticator app code."),
          !!data.totpEnabled, async v => {
            if (v) {
              const d = await run(() => api("/api/auth/security/totp/setup", { method: "POST", body: "{}" }));
              if (d?.data) setTotpSetup(d.data);
            } else {
              await run(() => api("/api/auth/security/totp/disable",
                { method: "POST", body: JSON.stringify(confirmBody()) }), L("অথেনটিকেটর বন্ধ হয়েছে", "Authenticator turned off"));
            }
          })}
        {row(L("নতুন ডিভাইসে লগইন হলে ইমেইল", "Email me on new-device login"),
          L("অচেনা ডিভাইস/ব্রাউজার থেকে লগইন হলে সতর্ক ইমেইল যাবে।", "Alert email when an unknown device/browser signs in."),
          data.newDeviceAlertsEnabled !== false, v => toggle("newDeviceAlertsEnabled", v))}
        {row(L("প্রতিবার লগইনে ইমেইল", "Email me on every login"),
          L("প্রতিটি সফল লগইনের খবর ইমেইলে যাবে।", "Every successful login is emailed to you."),
          !!data.loginAlertsEnabled, v => toggle("loginAlertsEnabled", v))}
      </div>

      {totpSetup && !data.totpEnabled && (
        <div className="bg-purple-50 rounded-2xl p-4 mt-4 text-center">
          <p className="font-black">{L("অথেনটিকেটর অ্যাপে QR স্ক্যান করুন", "Scan this QR with your authenticator app")}</p>
          {totpSetup.qrDataUrl
            ? <img src={totpSetup.qrDataUrl} alt="TOTP QR" className="mx-auto my-3 w-56 h-56 bg-white rounded-2xl p-2" />
            : null}
          <p className="text-sm text-slate-600 break-all">
            {L("স্ক্যান না হলে এই কী লিখুন:", "Or enter this key manually:")}{" "}
            <b className="font-mono select-all">{totpSetup.secret}</b>
          </p>
          <div className="flex gap-2 mt-3 max-w-sm mx-auto">
            <input value={totpCode} onChange={e => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric" autoComplete="one-time-code" placeholder="123456" className={input} />
            <button type="button" disabled={busy || totpCode.length !== 6}
              className="grad text-white font-black px-5 rounded-full disabled:opacity-40 shrink-0"
              onClick={async () => {
                const d = await run(() => api("/api/auth/security/totp/enable",
                  { method: "POST", body: JSON.stringify({ code: totpCode }) }),
                  L("অথেনটিকেটর চালু হয়েছে", "Authenticator turned on"));
                if (d) { setTotpSetup(null); setTotpCode(""); }
              }}>{L("চালু করুন", "Enable")}</button>
          </div>
        </div>
      )}

      <div className="bg-slate-50 rounded-2xl p-4 mt-4 space-y-2">
        <p className="font-black text-sm flex items-center gap-2"><ShieldCheck size={17} className="text-purple-700" aria-hidden="true" />{L("নিরাপত্তা বদলাতে নিশ্চিতকরণ", "Confirm sensitive changes")}</p>
        <p className="text-sm text-slate-500">
          {L("টু-স্টেপ বন্ধ/রিকভারি কোড বদলাতে বর্তমান পাসওয়ার্ড অথবা যাচাই কোড লাগবে।",
            "Turning off two-step or regenerating recovery codes needs your current password or a verification code.")}
        </p>
        <input type="password" autoComplete="current-password" value={confirmPassword}
          onChange={e => setConfirmPassword(e.target.value)} className={input}
          placeholder={L("বর্তমান পাসওয়ার্ড", "Current password")} />
        <div className="flex gap-2">
          <input value={confirmCode} onChange={e => setConfirmCode(e.target.value.trim())}
            autoComplete="one-time-code" className={input}
            placeholder={L("অথবা যাচাই/রিকভারি কোড", "Or verification/recovery code")} />
          {data.hasEmail && (
            <button type="button" disabled={busy}
              className="border-2 border-purple-200 text-purple-700 font-black px-4 rounded-full shrink-0 disabled:opacity-40 inline-flex items-center gap-1.5"
              onClick={() => run(() => api("/api/auth/security/confirm-code", { method: "POST", body: "{}" }),
                L("কোড ইমেইলে পাঠানো হয়েছে", "Code sent to your email"))}>
              <Mail size={15} aria-hidden="true" />{L("ইমেইলে কোড পাঠান", "Email me a code")}
            </button>
          )}
        </div>
        {(data.email2faEnabled || data.totpEnabled) && (
          <p className="text-sm text-slate-600">
            <KeyRound size={15} className="inline-block align-text-bottom mr-1 text-purple-700" aria-hidden="true" />{L(`রিকভারি কোড বাকি: ${data.recoveryCodesRemaining}টি`, `Recovery codes left: ${data.recoveryCodesRemaining}`)}{" "}
            <button type="button" disabled={busy} className="font-black text-purple-700 inline-flex items-center gap-1"
              onClick={() => run(() => api("/api/auth/security/recovery/regenerate",
                { method: "POST", body: JSON.stringify(confirmBody()) }),
                L("নতুন রিকভারি কোড তৈরি হয়েছে", "New recovery codes generated"))}>
              <RefreshCw size={13} aria-hidden="true" />{L("নতুন কোড বানান", "Regenerate")}
            </button>
          </p>
        )}
      </div>

      <div className="bg-slate-50 rounded-2xl p-4 mt-4">
        <p className="font-black flex items-center gap-2"><ScanFace size={18} className="text-purple-700" aria-hidden="true" />{L("Face যাচাই", "Face Verification")}</p>
        <label className="flex items-start gap-2 mt-3 text-sm font-bold cursor-pointer">
          <input type="checkbox" checked={faceConsent} disabled={busy} className="mt-1"
            onChange={e => {
              setFaceConsent(e.target.checked);
              run(() => api("/api/auth/security/face", { method: "PATCH",
                body: JSON.stringify({ consent: e.target.checked }) }),
                e.target.checked ? L("সম্মতি সেভ হয়েছে", "Consent saved") : L("সম্মতি তুলে নেওয়া হয়েছে", "Consent withdrawn"));
            }} />
          <span>{L("আমি সম্মতি দিচ্ছি", "I agree")}</span>
        </label>
{faceConsent && <FaceVerify mode="enroll" lang={lang} onDone={load} />}
        {faceConsent && data.faceEnrolled && <FaceVerify mode="verify" lang={lang} onDone={load} />}
        {data.faceEnabled && (
          <button type="button" disabled={busy}
            className="mt-3 border-2 border-red-200 text-red-600 font-black px-5 py-2 rounded-full disabled:opacity-40"
            onClick={() => run(() => api("/api/auth/security/face", { method: "PATCH",
              body: JSON.stringify({ enabled: false }) }), L("ফেস যাচাই বন্ধ হয়েছে", "Face verification turned off"))}>
            {L("ফেস যাচাই বন্ধ করুন", "Turn off face verification")}
          </button>
        )}
      </div>

      {Array.isArray(data.knownDevices) && data.knownDevices.length > 0 && (
        <div className="mt-5">
          <p className="font-black flex items-center gap-2"><Smartphone size={18} className="text-purple-700" aria-hidden="true" />{L("চেনা ডিভাইস", "Known devices")}</p>
          <div className="space-y-2 mt-2">
            {data.knownDevices.map((d: any) => (
              <div key={d.id} className="flex items-center gap-2 bg-slate-50 rounded-xl px-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-bold break-words">{d.label || L("ডিভাইস", "Device")}</p>
                  <p className="text-xs text-slate-500 break-all">
                    {[d.location, d.ip, d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : ""].filter(Boolean).join(" • ")}
                  </p>
                </div>
                <button type="button" disabled={busy} className="text-red-600 font-black shrink-0 inline-flex items-center gap-1"
                  onClick={() => run(() => api(`/api/auth/security/devices/${d.id}`, { method: "DELETE" }),
                    L("ডিভাইস সরানো হয়েছে", "Device removed"))}>
                  <Trash2 size={14} aria-hidden="true" />{L("সরান", "Remove")}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {Array.isArray(data.events) && data.events.length > 0 && (
        <div className="mt-5">
          <p className="font-black flex items-center gap-2"><ScrollText size={18} className="text-purple-700" aria-hidden="true" />{L("সাম্প্রতিক নিরাপত্তা ঘটনা", "Recent security activity")}</p>
          <div className="space-y-1.5 mt-2">
            {data.events.slice(0, 10).map((e: any) => (
              <p key={e._id} className="text-sm text-slate-600 break-words">
                <b>{e.type}</b> • {new Date(e.createdAt).toLocaleString()}
                {e.device ? ` • ${e.device}` : ""}{e.location ? ` • ${e.location}` : ""}
              </p>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
