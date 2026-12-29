"use client";
import { ClipboardList, Copy, KeyRound, LockKeyhole, ReceiptText, ScanFace, ShieldCheck, Smartphone, TriangleAlert } from "lucide-react";
// Master security settings (customer + admin only; server enforces 403 for
// operator/manager, this card then renders nothing). King: admin MUST
// enable at least one high security (Email 2FA / TOTP / Face) — the admin
// Shell hard-gates every other page to /security until one is on.
import { useEffect, useRef, useState } from "react";
import { api, clearStaffSession, fmtDate, fmtDateTime } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import FaceVerify from "@/components/FaceVerify";

export default function SecuritySettings({ section = "all" }: { section?: "all" | "password" | "face" | "twofa" }) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [data, setData] = useState<any>(null);
  const [hidden, setHidden] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmCode, setConfirmCode] = useState("");
  // Off / view-recovery flow: password first, then emailed code, then confirm.
  const [pending, setPending] = useState<any>(null); // {action,label,run}
  const [confirmationToken, setConfirmationToken] = useState("");
  const [totpSetup, setTotpSetupState] = useState<any>(null);
  const totpRef = useRef<HTMLDivElement>(null);
  // King mobile bug: switching to the Authenticator app and back must not
  // lose the QR/setup (auto-update reload / tab discard). Keep the pending
  // setup in sessionStorage (this tab only, 15-min server expiry) and
  // restore it on mount; cleared once enabled.
  const setTotpSetup = (v: any) => {
    setTotpSetupState(v);
    try {
      if (v) sessionStorage.setItem("firoza-totp-setup", JSON.stringify({ ...v, at: Date.now() }));
      else sessionStorage.removeItem("firoza-totp-setup");
    } catch {}
  };
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("firoza-totp-setup");
      if (!raw) return;
      const v = JSON.parse(raw);
      if (Date.now() - (v.at || 0) < 14 * 60_000) setTotpSetupState(v);
      else sessionStorage.removeItem("firoza-totp-setup");
    } catch {}
  }, []);
  useEffect(() => {
    if (!totpSetup) return;
    const t = setTimeout(() => totpRef.current
      ?.scrollIntoView({ behavior: "smooth", block: "center" }), 150);
    return () => clearTimeout(t);
  }, [totpSetup]);
  const [totpCode, setTotpCode] = useState("");
  const [totpPassword, setTotpPassword] = useState("");
  const [facePassword, setFacePassword] = useState("");
  const [faceConfirmToken, setFaceConfirmToken] = useState("");
  const [faceConfirmCode, setFaceConfirmCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const recoveryRef = useRef<HTMLDivElement>(null);
  // Mobile: codes appear above the confirm box — auto-scroll so ALL
  // codes are seen without hunting/scrolling manually.
  useEffect(() => {
    if (!recoveryCodes.length) return;
    const t = setTimeout(() => recoveryRef.current
      ?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
    return () => clearTimeout(t);
  }, [recoveryCodes]);
  const [faceConsent, setFaceConsent] = useState(false);
  const [curPass, setCurPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [passMsg, setPassMsg] = useState("");
  const [faceAttempts, setFaceAttempts] = useState<any[] | null>(null);
  const [evidence, setEvidence] = useState<{ id: string; image: string } | null>(null);

  const load = () => api("/api/auth/security")
    .then(d => { setData(d.data); setFaceConsent(!!d.data.faceConsentAt); })
    .catch(() => setHidden(true));
  useEffect(() => { load(); }, []);
  useEffect(() => { if (data?.totpEnabled) setTotpSetup(null); }, [data?.totpEnabled]);
  useEffect(() => {
    if (!data) return;
    try {
      window.dispatchEvent(new CustomEvent("firoza-security-changed", {
        detail: { hasHighSecurity: !!(data.email2faEnabled || data.totpEnabled) },
      }));
    } catch {}
  }, [data?.email2faEnabled, data?.totpEnabled, data?.faceEnabled]);
  useEffect(() => {
    if (!data) return;
    const go = () => {
      const id = location.hash.replace("#", "");
      if (!["security-face", "security-twofa", "security-password"].includes(id)) return;
      const el = document.getElementById(id);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      el.classList.add("ring-4", "ring-purple-300");
      setTimeout(() => el.classList.remove("ring-4", "ring-purple-300"), 2500);
    };
    const t = setTimeout(go, 120);
    window.addEventListener("hashchange", go);
    return () => { clearTimeout(t); window.removeEventListener("hashchange", go); };
  }, [data]);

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
  const startPending = (action: string, label: string, execute: (body: any) => Promise<any>, enable = false) => {
    setPending({ action, label, execute, enable });
    setTimeout(() => document.getElementById("security-confirm")
      ?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
    setConfirmPassword(""); setConfirmCode(""); setConfirmationToken("");
    setMsg(enable
      ? L("চালু করতে বর্তমান পাসওয়ার্ড দিন।", "Enter your current password to turn this on.")
      : L("আগে বর্তমান পাসওয়ার্ড দিন — তারপর ইমেইলে কোড যাবে।",
        "Enter your current password first — then a code will be emailed to you."));
  };
  const toggle = (key: string, value: boolean, action?: string, label?: string) => {
    if (!value && action) {
      startPending(action, label || "", body => api("/api/auth/security",
        { method: "PATCH", body: JSON.stringify({ [key]: false, ...body }) }));
      return;
    }
    if (value && key === "email2faEnabled") {
      startPending("enable-email-2fa", L("ইমেইল টু-স্টেপ চালু", "Turn on email two-step"),
        body => api("/api/auth/security", { method: "PATCH",
          body: JSON.stringify({ email2faEnabled: true, ...body }) }), true);
      return;
    }
    run(() => api("/api/auth/security", { method: "PATCH",
      body: JSON.stringify({ [key]: value }) }), L("সেভ হয়েছে", "Saved"));
  };
  async function requestEmailCode() {
    if (!pending || busy) return;
    if (pending.enable && data.hasPassword) { // enabling: password reauth
      const d = await run(() => pending.execute({ currentPassword: confirmPassword }),
        L("চালু হয়েছে", "Turned on"));
      if (d) { setPending(null); setConfirmPassword(""); }
      return;
    }
    if (!data.hasEmail) { // phone-only: password-only confirm, no email exists
      const d = await run(() => pending.execute({ currentPassword: confirmPassword }),
        L("নিশ্চিত হয়েছে", "Confirmed"));
      if (d) setPending(null);
      return;
    }
    const d = await run(() => api("/api/auth/security/confirm-code", { method: "POST",
      body: JSON.stringify({ action: pending.action, currentPassword: confirmPassword }) }),
      L("কোড ইমেইলে পাঠানো হয়েছে — কোড বসিয়ে নিশ্চিত করুন",
        "Code sent to your email — enter it and confirm"));
    if (d?.confirmationToken) setConfirmationToken(d.confirmationToken);
  }
  async function confirmPending() {
    if (!pending || busy) return;
    const d = await run(() => pending.execute({ confirmationToken, confirmCode }),
      L("নিশ্চিত হয়েছে", "Confirmed"));
    if (d) { setPending(null); setConfirmPassword(""); setConfirmCode(""); setConfirmationToken(""); }
  }

  async function submitPasswordChange(proof?: any) {
    if (newPass.length < 8) { setPassMsg(L("নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষর হতে হবে", "New password must be at least 8 characters")); return; }
    if (newPass !== confirmPass) { setPassMsg(L("দুইবার দেওয়া নতুন পাসওয়ার্ড মেলেনি", "The two new passwords do not match")); return; }
    if (newPass === curPass) { setPassMsg(L("নতুন পাসওয়ার্ড আগেরটার থেকে আলাদা দিন", "New password must be different from the current one")); return; }
    setPassMsg("");
    const d = await run(() => api("/api/auth/security/password-change", { method: "POST",
      body: JSON.stringify({ currentPassword: curPass, newPassword: newPass, ...(proof || {}) }) }));
    if (d) {
      setCurPass(""); setNewPass(""); setConfirmPass("");
      // King: password change logs out ALL devices incl. this one.
      if (d.data?.changedDirectly) {
        setPassMsg(L("পাসওয়ার্ড বদলে গেছে। সব ডিভাইস লগআউট হয়েছে — নতুন পাসওয়ার্ড দিয়ে আবার লগইন করুন।",
          "Password changed. All devices were signed out — login again with the new password."));
        clearStaffSession();
        setTimeout(() => window.location.replace("/login?expired=1"), 1200);
        return;
      }
      setPassMsg(false
        ? L("পাসওয়ার্ড বদলে গেছে। সব ডিভাইস লগআউট হয়েছে।", "Password changed. All devices were signed out.")
        : L("ইমেইলে Approve / Reject পাঠানো হয়েছে। ইমেইলে Approve চাপলেই নতুন পাসওয়ার্ড চালু হবে।",
          "Approve / Reject sent to your email. Tap Approve in the email and the new password starts working."));
    }
  }

  if (hidden) return null;
  if (!data) return <div className="bg-white rounded-3xl shadow-sm p-6 mt-6 animate-pulse h-32" />;
  const input = "w-full min-h-[44px] border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white min-w-0";
  const row = (title: string, sub: string, on: boolean, onChange: (v: boolean) => void, disabled = false) => (
    <div className="flex items-start justify-between gap-3 py-3 border-b border-slate-100 last:border-0">
      <div className="min-w-0">
        <p className="font-black">{title}</p>
        <p className="text-sm text-slate-500">{sub}</p>
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label={title} disabled={busy || disabled}
        onClick={() => onChange(!on)}
        className={`flex shrink-0 w-14 h-11 items-center rounded-full p-1 transition disabled:opacity-40 ${on ? "bg-green-600" : "bg-slate-300"}`}>
        <span aria-hidden="true" className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${on ? "translate-x-6" : ""}`} />
      </button>
    </div>
  );

  return (
    <section className="bg-white rounded-3xl shadow-sm p-6 mt-6 text-left max-w-2xl mx-auto w-full">
      <h2 className="text-xl font-black"><LockKeyhole size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("নিরাপত্তা সেটিংস", "Security Settings")}</h2>
      {!(data.email2faEnabled || data.totpEnabled) ? (
        <div role="alert" className="bg-red-50 border-2 border-red-300 text-red-800 rounded-2xl p-4 mt-3">
          <p className="font-black flex items-start gap-2">
            <TriangleAlert size={20} strokeWidth={2.2} aria-hidden="true" className="shrink-0 mt-0.5" />
            <span>{L("উচ্চ নিরাপত্তা চালু নেই — অন্তত একটি চালু করুন",
              "No high security is on — enable at least one")}</span>
          </p>
          <p className="text-sm font-bold mt-1.5">
            {L("অ্যাডমিন প্যানেল ব্যবহার করতে নিচের যেকোনো একটি চালু করতেই হবে: ইমেইল টু-স্টেপ যাচাই অথবা অথেনটিকেটর অ্যাপ (TOTP)। শুধু Face যথেষ্ট নয় — Face অতিরিক্ত যাচাই। চালু হলেই বাকি পেজ খুলে যাবে।",
              "To use the admin panel you must enable one of these below: Email two-step verification or Authenticator app (TOTP). Face alone does not count — it is an extra check. The other pages open as soon as one is on.")}
          </p>
        </div>
      ) : (
        <p className="text-sm text-slate-500 mt-1">
          {L("উচ্চ নিরাপত্তা চালু আছে। চাইলে আরও একটি চালু করতে পারেন।", "High security is on. You can enable another one too if you like.")}
        </p>
      )}
      {msg && <p role="status" className="text-sm bg-purple-50 text-purple-800 rounded-xl p-3 mt-3 break-words">{msg}</p>}
      {(section === "all" || section === "twofa") && recoveryCodes.length > 0 && (
        <div ref={recoveryRef} data-pwa-update-block className="bg-amber-50 border border-amber-200 rounded-2xl p-4 mt-4 scroll-mt-32">
          <p className="font-black"><KeyRound size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("রিকভারি কোড — এখনই সেভ করুন, আর দেখানো হবে না", "Recovery codes — save them now, they will not be shown again")}</p>
          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-1.5 mt-2 font-mono text-base">
            {recoveryCodes.map(c => <button type="button" key={c} title={L("কপি করতে ট্যাপ করুন", "Tap to copy")} onClick={() => navigator.clipboard?.writeText(c).then(() => setMsg(L("কোড কপি হয়েছে", "Code copied"))).catch(() => {})} className="bg-white rounded-lg px-2 py-2 text-center select-all font-mono font-bold break-all">{c}</button>)}
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" className="grad text-white text-sm font-black min-h-[44px] px-4 py-2 rounded-full inline-flex items-center gap-1.5"
              onClick={() => {
                const text = `Firoza Super Shop — Recovery Codes
${recoveryCodes.join("\n")}
${L("নিরাপদ জায়গায় রাখুন। প্রতিটি কোড একবারই ব্যবহার করা যাবে।", "Keep somewhere safe. Each code works once.")}`;
                const a = document.createElement("a");
                a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
                a.download = "firoza-recovery-codes.txt"; a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 4000);
                setMsg(L("ডাউনলোড হয়েছে", "Downloaded"));
              }}>{L("ডাউনলোড", "Download")}</button>
            <button type="button" className="border-2 border-purple-300 text-purple-700 text-sm font-black min-h-[44px] px-4 py-2 rounded-full inline-flex items-center gap-1.5"
              onClick={() => navigator.clipboard?.writeText(recoveryCodes.join("\n")).then(() => setMsg(L("সব কপি হয়েছে", "All copied"))).catch(() => {})}>
              <Copy size={15} aria-hidden="true" />{L("সব কপি", "Copy all")}
            </button>
            <button type="button" className="border-2 border-purple-300 text-purple-700 text-sm font-black min-h-[44px] px-4 py-2 rounded-full"
              onClick={() => { const text = recoveryCodes.join("\n");
                if (navigator.share) navigator.share({ title: "Firoza Recovery Codes", text }).catch(() => {});
                else navigator.clipboard?.writeText(text).then(() => setMsg(L("কপি হয়েছে", "Copied"))).catch(() => {}); }}>
              {L("শেয়ার", "Share")}
            </button>
          </div>
        </div>
      )}

      {(section === "all" || section === "password") && (
      <div id="security-password" className="bg-purple-50/70 border border-purple-100 rounded-2xl p-4 mt-4 scroll-mt-32">
        <h3 className="font-black text-lg flex items-center gap-2"><KeyRound size={19} className="text-purple-700" aria-hidden="true" />{L("পাসওয়ার্ড বদলান", "Change Password")}</h3>
        <p className="text-sm text-slate-600 mt-1">{L("১) এখনকার পাসওয়ার্ড দিন  ২) নতুন পাসওয়ার্ড দিন  ৩) ইমেইলে Approve চাপুন — তাহলেই বদল হবে।",
          "1) Enter current password  2) Enter new password  3) Tap Approve in your email — then it changes.")}</p>
        <div className="space-y-2.5 mt-3">
          <input type={showPass ? "text" : "password"} autoComplete="current-password" value={curPass}
            onChange={e => setCurPass(e.target.value)} className={input}
            aria-label={L("১. এখনকার পাসওয়ার্ড", "1. Current password")} placeholder={L("১. এখনকার পাসওয়ার্ড", "1. Current password")} />
          <input type={showPass ? "text" : "password"} autoComplete="new-password" value={newPass}
            onChange={e => setNewPass(e.target.value)} className={input}
            aria-label={L("২. নতুন পাসওয়ার্ড (কমপক্ষে ৮ অক্ষর)", "2. New password (at least 8 characters)")} placeholder={L("২. নতুন পাসওয়ার্ড (কমপক্ষে ৮ অক্ষর)", "2. New password (at least 8 characters)")} />
          <input type={showPass ? "text" : "password"} autoComplete="new-password" value={confirmPass}
            onChange={e => setConfirmPass(e.target.value)} className={input}
            aria-label={L("আবার নতুন পাসওয়ার্ড দিন", "Type new password again")} placeholder={L("আবার নতুন পাসওয়ার্ড দিন", "Type new password again")} />
          <label className="flex min-h-[44px] items-center gap-2 text-sm font-bold text-slate-600 cursor-pointer">
            <input type="checkbox" checked={showPass} onChange={e => setShowPass(e.target.checked)} className="w-4 h-4 accent-purple-600" />
            {L("পাসওয়ার্ড দেখান", "Show password")}
          </label>
          {passMsg && <p role="status" className="text-sm bg-white text-purple-800 rounded-xl p-3 break-words font-bold">{passMsg}</p>}
          {data.faceEnabled ? (
            <div>
              <p className="text-sm font-bold text-slate-600">{L("Face চালু আছে — পাসওয়ার্ড বদলাতে Face যাচাইও লাগবে:", "Face is on — password change also needs Face verification:")}</p>
              <FaceVerify mode="password-change" lang={lang} onProof={async proof => { await submitPasswordChange(proof); }} />
            </div>
          ) : (
            <button type="button" disabled={busy || !curPass || !newPass || !confirmPass}
              onClick={() => submitPasswordChange()}
              className="grad text-white font-black px-6 py-3 rounded-full disabled:opacity-40 w-full sm:w-auto">
              {L("পাসওয়ার্ড বদলান", "Change Password")}
            </button>
          )}
          {!data.hasEmail && <p className="text-sm text-amber-700 font-bold">{L("আগে অ্যাকাউন্টে ইমেইল যোগ করুন — Approve ইমেইলে যাবে।", "Add an email to your account first — approval goes by email.")}</p>}
        </div>
      </div>

      )}
      {(section === "all" || section === "twofa") && (<>
      <div id="security-twofa" className="mt-2 scroll-mt-32">
        {row(L("ইমেইল টু-স্টেপ যাচাই", "Email two-step verification"),
          data.hasEmail
            ? L("লগইনের সময় ইমেইলে ৬ সংখ্যার কোড যাবে।", "A 6-digit code is emailed at login.")
            : L("আগে অ্যাকাউন্টে ইমেইল যোগ করুন।", "Add an email to your account first."),
          !!data.email2faEnabled, v => toggle("email2faEnabled", v, "disable-email-2fa", L("ইমেইল টু-স্টেপ বন্ধ", "Turn off email two-step")), !data.hasEmail && !data.email2faEnabled)}
        {row(L("অথেনটিকেটর অ্যাপ (TOTP)", "Authenticator app (TOTP)"),
          L("Google Authenticator জাতীয় অ্যাপের কোড দিয়ে লগইন যাচাই।", "Verify login with an authenticator app code."),
          !!data.totpEnabled, async v => {
            if (v) {
              startPending("enable-totp", L("অথেনটিকেটর চালু", "Turn on authenticator"),
                async body => {
                  const d = await api("/api/auth/security/totp/setup",
                    { method: "POST", body: JSON.stringify(body) });
                  if (d?.data) setTotpSetup(d.data);
                  return { ok: true };
                }, true);
            } else {
              startPending("disable-totp", L("অথেনটিকেটর বন্ধ", "Turn off authenticator"),
                body => api("/api/auth/security/totp/disable",
                  { method: "POST", body: JSON.stringify(body) }));
            }
          })}
        {row(L("নতুন ডিভাইসে লগইন হলে ইমেইল", "Email me on new-device login"),
          L("অচেনা ডিভাইস/ব্রাউজার থেকে লগইন হলে সতর্ক ইমেইল যাবে।", "Alert email when an unknown device/browser signs in."),
          data.newDeviceAlertsEnabled !== false, v => toggle("newDeviceAlertsEnabled", v, "disable-new-device-alerts", L("নতুন ডিভাইস ইমেইল বন্ধ", "Turn off new-device email")))}
        {row(L("প্রতিবার লগইনে ইমেইল", "Email me on every login"),
          L("প্রতিটি সফল লগইনের খবর ইমেইলে যাবে।", "Every successful login is emailed to you."),
          !!data.loginAlertsEnabled, v => toggle("loginAlertsEnabled", v, "disable-login-alerts", L("প্রতিবার লগইন ইমেইল বন্ধ", "Turn off every-login email")))}
      </div>

      {totpSetup && !data.totpEnabled && (
        <div ref={totpRef} data-pwa-update-block className="bg-purple-50 rounded-2xl p-4 mt-4 text-center scroll-mt-32">
          <p className="font-black">{L("অথেনটিকেটর অ্যাপে QR স্ক্যান করুন", "Scan this QR with your authenticator app")}</p>
          {totpSetup.qrDataUrl
            ? <img decoding="async" src={totpSetup.qrDataUrl} alt="TOTP QR" className="mx-auto my-3 w-56 h-56 bg-white rounded-2xl p-2" />
            : null}
          {totpSetup.otpauthUrl && (
            <a href={totpSetup.otpauthUrl}
              className="grad text-white font-black px-6 py-3 rounded-full inline-block my-2">
              {L("অথেনটিকেটর অ্যাপ খুলুন", "Open Authenticator App")}
            </a>
          )}
          <p className="text-sm text-slate-600 break-all">
            {L("স্ক্যান না হলে এই কী লিখুন:", "Or enter this key manually:")}{" "}
            <b className="font-mono select-all">{totpSetup.secret}</b>
          </p>
          {data.hasPassword && (
            <input type="password" autoComplete="current-password" value={totpPassword}
              onChange={e => setTotpPassword(e.target.value)} className={`${input} mt-3 max-w-sm mx-auto block`}
              aria-label={L("বর্তমান পাসওয়ার্ড", "Current password")} placeholder={L("বর্তমান পাসওয়ার্ড", "Current password")} />
          )}
          <div className="flex gap-2 mt-3 max-w-sm mx-auto">
            <input value={totpCode} onChange={e => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric" autoComplete="one-time-code" placeholder="123456" className={input} />
            <button type="button" disabled={busy || totpCode.length !== 6}
              className="grad text-white font-black px-5 rounded-full disabled:opacity-40 shrink-0"
              onClick={async () => {
                const d = await run(() => api("/api/auth/security/totp/enable",
                  { method: "POST", body: JSON.stringify({ code: totpCode, currentPassword: totpPassword }) }),
                  L("অথেনটিকেটর চালু হয়েছে", "Authenticator turned on"));
                if (d) { setTotpSetup(null); setTotpCode(""); }
              }}>{L("চালু করুন", "Enable")}</button>
          </div>
        </div>
      )}

      </>)}
      {(section !== "password") && (
      <div id="security-confirm" className="bg-slate-50 rounded-2xl p-4 mt-4 space-y-2 scroll-mt-32">
        <p className="font-black text-sm">{L("নিরাপত্তা বদলাতে নিশ্চিতকরণ", "Confirm sensitive changes")}</p>
        <p className="text-sm text-slate-500">
          {L("কোনো সেটিং বন্ধ করতে বা রিকভারি কোড আবার দেখতে: আগে বর্তমান পাসওয়ার্ড, তারপর ইমেইলে আসা কোড বসিয়ে নিশ্চিত করতে হবে।",
            "To turn a setting off or view recovery codes again: enter your current password, then confirm with the code emailed to you.")}
        </p>
        {(data.email2faEnabled || data.totpEnabled) && (
          <p className="text-sm text-slate-600">
            {L(`রিকভারি কোড বাকি: ${data.recoveryCodesRemaining}টি`, `Recovery codes left: ${data.recoveryCodesRemaining}`)}{" "}
            <button type="button" disabled={busy} className="font-black text-purple-700"
              onClick={() => startPending("recovery-codes",
                L("রিকভারি কোড দেখুন (নতুন কোড তৈরি হবে, পুরনো বন্ধ হয়ে যাবে)",
                  "View recovery codes (new codes are made, old ones stop working)"),
                body => api("/api/auth/security/recovery/regenerate",
                  { method: "POST", body: JSON.stringify(body) }))}>
              {L("রিকভারি কোড দেখুন", "View recovery codes")}
            </button>
          </p>
        )}
        {pending && (
          <div data-pwa-update-block className="bg-white border-2 border-purple-200 rounded-2xl p-3 space-y-2">
            <p className="font-black text-sm">{pending.label}</p>
            <input type="password" autoComplete="current-password" value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)} className={input}
              aria-label={L("বর্তমান পাসওয়ার্ড", "Current password")} placeholder={L("বর্তমান পাসওয়ার্ড", "Current password")} />
            {!confirmationToken ? (
              <div className="flex gap-2 flex-wrap">
                <button type="button" disabled={busy || (data.hasPassword && !confirmPassword)}
                  className="grad text-white font-black min-h-[44px] px-5 py-2 rounded-full disabled:opacity-40"
                  onClick={requestEmailCode}>
                  {pending.enable && data.hasPassword
                    ? L("পাসওয়ার্ড দিয়ে চালু করুন", "Turn on with password")
                    : data.hasEmail ? L("ইমেইলে কোড পাঠান", "Email me the code") : L("পাসওয়ার্ড দিয়ে নিশ্চিত করুন", "Confirm with password")}
                </button>
                <button type="button" disabled={busy} className="border-2 border-slate-200 font-black min-h-[44px] px-5 py-2 rounded-full"
                  onClick={() => setPending(null)}>{L("বাতিল", "Cancel")}</button>
              </div>
            ) : (
              <>
                <input value={confirmCode} inputMode="numeric" autoComplete="one-time-code"
                  onChange={e => setConfirmCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  className={input} aria-label={L("ইমেইলের ৬ সংখ্যার কোড", "6-digit code from email")} placeholder={L("ইমেইলের ৬ সংখ্যার কোড", "6-digit code from email")} />
                <div className="flex gap-2 flex-wrap">
                  <button type="button" disabled={busy || confirmCode.length !== 6}
                    className="grad text-white font-black min-h-[44px] px-5 py-2 rounded-full disabled:opacity-40"
                    onClick={confirmPending}>{L("নিশ্চিত করুন", "Confirm")}</button>
                  <button type="button" disabled={busy} className="border-2 border-purple-200 text-purple-700 font-black min-h-[44px] px-5 py-2 rounded-full"
                    onClick={requestEmailCode}>{L("আবার কোড পাঠান", "Resend code")}</button>
                  <button type="button" disabled={busy} className="border-2 border-slate-200 font-black min-h-[44px] px-5 py-2 rounded-full"
                    onClick={() => setPending(null)}>{L("বাতিল", "Cancel")}</button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      )}
      {(section === "all" || section === "face") && (
      <div id="security-face" className="bg-slate-50 rounded-2xl p-4 mt-4 scroll-mt-32">
        <div className="flex items-center justify-between gap-3">
          <p className="font-black flex items-center gap-2"><ScanFace size={19} className="text-purple-700" aria-hidden="true" />{L("Face যাচাই", "Face Verification")}</p>
          <span role="status" className={`shrink-0 text-xs font-black px-3 py-1 rounded-full ${data.faceEnabled ? "bg-green-100 text-green-700" : "bg-slate-200 text-slate-600"}`}>
            {data.faceEnabled ? L("● চালু", "● ON") : L("○ বন্ধ", "○ OFF")}
          </span>
        </div>
        {!data.faceEnabled && (
          <p className="text-xs font-semibold text-slate-500 mt-2">
            {L("বাটনে চাপ দিলেই সম্মতি — পলক + মাথা ঘোরান। সাধারণ ছবি রাখা হয় না; ভুল Face হলে প্রমাণের ছবি এনক্রিপ্ট করে ৩০ দিন রাখা হয় ও ইমেইলে যায়।",
              "Tap the button to agree — blink + turn your head. No normal photo is stored; if the face is wrong, an evidence photo is kept encrypted for 30 days and emailed to you.")}
          </p>
        )}
        {data.faceEnabled ? (
          <FaceVerify mode="verify" lang={lang} onDone={load} fullWidth
            label={L("Face যাচাই করুন", "Verify Face")} />
        ) : data.faceEnrolled && faceConsent ? (
          <button type="button" disabled={busy}
            className="grad text-white font-black w-full px-5 py-3.5 rounded-full disabled:opacity-40 mt-3 inline-flex items-center justify-center gap-2"
            onClick={() => startPending("face-enroll", L("Face চালু", "Turn on Face"),
              body => api("/api/auth/security/face", { method: "PATCH",
                body: JSON.stringify({ enabled: true, ...body }) }), true)}>
            <ScanFace size={20} aria-hidden="true" />{L("Face চালু করুন", "Turn On Face")}
          </button>
        ) : (
          <>
          {data.hasPassword ? (
            <input type="password" autoComplete="current-password" value={facePassword}
              onChange={e => setFacePassword(e.target.value)} className={`${input} mt-3`}
              aria-label={L("বর্তমান পাসওয়ার্ড (Face চালু করতে লাগবে)", "Current password (required to turn on Face)")} placeholder={L("বর্তমান পাসওয়ার্ড (Face চালু করতে লাগবে)", "Current password (required to turn on Face)")} />
          ) : (
            <div className="mt-3 space-y-2">
              <p className="text-sm text-slate-500">{L("পাসওয়ার্ড নেই — ইমেইলের কোড দিয়ে নিশ্চিত করুন।", "No password on this account — confirm with an emailed code.")}</p>
              <div className="flex gap-2 flex-wrap">
                <button type="button" disabled={busy}
                  className="border-2 border-purple-300 text-purple-700 font-black min-h-[44px] px-4 py-2 rounded-full disabled:opacity-40"
                  onClick={async () => {
                    const d = await run(() => api("/api/auth/security/confirm-code",
                      { method: "POST", body: JSON.stringify({ action: "face-enroll" }) }),
                      L("কোড ইমেইলে পাঠানো হয়েছে", "Code sent to your email"));
                    if (d?.confirmationToken) setFaceConfirmToken(d.confirmationToken);
                  }}>{L("ইমেইলে কোড পাঠান", "Email me the code")}</button>
                <input value={faceConfirmCode} inputMode="numeric" autoComplete="one-time-code"
                  onChange={e => setFaceConfirmCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  className={`${input} max-w-[180px]`} aria-label={L("ইমেইলের কোড", "Email code")} placeholder={L("ইমেইলের কোড", "Email code")} />
              </div>
            </div>
          )}
          <FaceVerify mode="enroll" lang={lang} onDone={load} fullWidth
            label={L("Face চালু করুন", "Turn On Face")}
            extraBody={() => data.hasPassword
              ? { currentPassword: facePassword }
              : { confirmationToken: faceConfirmToken, confirmCode: faceConfirmCode }}
            onBeforeStart={async () => {
              if (data.hasPassword && !facePassword)
                throw new Error(L("আগে বর্তমান পাসওয়ার্ড দিন", "Enter your current password first"));
              if (!data.hasPassword && (!faceConfirmToken || faceConfirmCode.length !== 6))
                throw new Error(L("আগে ইমেইলের কোড দিন", "Enter the emailed code first"));
              if (!faceConsent) {
                await api("/api/auth/security/face", { method: "PATCH",
                  body: JSON.stringify({ consent: true }) });
                setFaceConsent(true);
              }
            }} />
          </>
        )}
        <div className="flex items-center gap-4 mt-3 text-sm">
          {(data.faceEnabled || data.faceConsentAt) && (
            <button type="button" disabled={busy} className="font-black text-red-600 disabled:opacity-40"
              onClick={() => startPending("disable-face", L("Face যাচাই বন্ধ ও সম্মতি তুলে নেওয়া", "Turn off face verification and withdraw consent"),
                body => api("/api/auth/security/face", { method: "PATCH",
                  body: JSON.stringify({ consent: false, ...body }) })
                  .then(async d => { setFaceConsent(false); await load(); return d; }))}>
              {L("বন্ধ করুন", "Turn off")}
            </button>
          )}
          <button type="button" disabled={busy} className="font-black text-purple-700 disabled:opacity-40"
            onClick={() => faceAttempts
              ? setFaceAttempts(null)
              : api("/api/auth/security/face/attempts").then(d => setFaceAttempts(d.data || [])).catch(e => setMsg(e.message))}>
            {L("চেষ্টা ও প্রমাণের ছবি", "Attempts & evidence")}
          </button>
        </div>
        {faceAttempts && (faceAttempts.length === 0
          ? <p className="text-sm text-slate-500 mt-2">{L("কোনো Face চেষ্টা নেই", "No face attempts yet")}</p>
          : <div className="space-y-2 mt-2">{faceAttempts.slice(0, 10).map((a: any) => (
            <div key={a.id} className="bg-white rounded-xl px-3 py-2 text-sm">
              <b className={a.result === "failed" ? "text-red-600" : "text-green-700"}>{a.result === "failed" ? L("মেলেনি", "Failed") : L("মিলেছে", "Verified")}</b>
              {" • "}{a.purpose} • {fmtDateTime(a.createdAt)}
              <span className="block text-xs text-slate-500 break-all">{[a.device, a.browser, a.location, a.ip].filter(Boolean).join(" • ")}</span>
              {a.hasEvidence && <button type="button" className="text-purple-700 font-black mt-1"
                onClick={() => api(`/api/auth/security/face/attempts/${a.id}/image`).then(d => setEvidence({ id: a.id, image: d.data.image })).catch(e => setMsg(e.message))}>
                {L("প্রমাণের ছবি দেখুন", "View evidence photo")}</button>}
              {evidence?.id === a.id && <img decoding="async" src={evidence?.image} alt={L("প্রমাণের ছবি", "Evidence photo")} className="mt-2 w-40 rounded-2xl" />}
            </div>))}</div>)}
      </div>
      )}
      {section === "all" && (<>
      {Array.isArray(data.knownDevices) && data.knownDevices.length > 0 && (
        <div className="mt-5">
          <p className="font-black"><Smartphone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("চেনা ডিভাইস", "Known devices")}</p>
          <div className="space-y-2 mt-2">
            {data.knownDevices.map((d: any) => (
              <div key={d.id} className="flex items-center gap-2 bg-slate-50 rounded-xl px-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-bold break-words">{d.label || L("ডিভাইস", "Device")}</p>
                  <p className="text-xs text-slate-500 break-all">
                    {[d.location, d.ip, d.lastSeenAt ? fmtDateTime(d.lastSeenAt) : ""].filter(Boolean).join(" • ")}
                  </p>
                </div>
                <button type="button" disabled={busy} className="text-red-600 font-black shrink-0"
                  onClick={() => run(() => api(`/api/auth/security/devices/${d.id}`, { method: "DELETE" }),
                    L("ডিভাইস সরানো হয়েছে", "Device removed"))}>
                  {L("সরান", "Remove")}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {Array.isArray(data.events) && data.events.length > 0 && (
        <div className="mt-5">
          <p className="font-black"><ReceiptText size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("সাম্প্রতিক নিরাপত্তা ঘটনা", "Recent security activity")}</p>
          <div className="space-y-1.5 mt-2">
            {data.events.slice(0, 10).map((e: any) => (
              <p key={e._id} className="text-sm text-slate-600 break-words">
                <b>{e.type}</b> • {fmtDateTime(e.createdAt)}
                {e.device ? ` • ${e.device}` : ""}{e.location ? ` • ${e.location}` : ""}
              </p>
            ))}
          </div>
        </div>
      )}
      </>)}
    </section>
  );
}
