"use client";
import { BarChart3, Check, KeyRound, ReceiptText, RefreshCw, ScrollText, ShieldCheck, Siren, X } from "lucide-react";
// Admin security dashboard (server: /api/admin/security/dashboard, admin
// role only — operator/manager get 403). Risk events, unacknowledged
// alerts, pending reset requests, 2FA adoption, audit trail.
import { useEffect, useState } from "react";
import { api, fmtDate, fmtDateTime } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { Reveal } from "@/components/Shell";
import Link from "next/link";
import { ChevronRight, KeyRound as KeyIcon, Mail, ScanFace } from "lucide-react";

const SEVERITY_STYLE: Record<string, string> = {
  critical: "bg-red-600 text-white", high: "bg-red-100 text-red-700",
  medium: "bg-amber-100 text-amber-800", low: "bg-sky-100 text-sky-700",
  info: "bg-slate-100 text-slate-600",
};

export default function AdminSecurity() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [evidence, setEvidence] = useState<{ id: string; image: string } | null>(null);
  const load = () => api("/api/admin/security/dashboard")
    .then(d => setData(d.data))
    .catch(e => setMsg(e.message));
  useEffect(() => { load(); }, []);

  const eventRow = (e: any, ack = false) => (
    <div key={e._id} className="bg-white rounded-2xl shadow-sm p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`text-xs font-black px-2.5 py-1 rounded-full ${SEVERITY_STYLE[e.severity] || SEVERITY_STYLE.info}`}>
          {e.severity}
        </span>
        <b className="break-words">{e.type}</b>
        <span className="text-xs text-slate-500 break-all">
          {e.user?.name || ""}{e.user?.email ? ` • ${e.user.email}` : ""}{e.role ? ` (${e.role})` : ""}
        </span>
        <span className="ml-auto text-xs text-slate-400">{fmtDateTime(e.createdAt)}</span>
      </div>
      {e.detail && <p className="text-sm text-slate-600 mt-1 break-words">{e.detail}</p>}
      <p className="text-xs text-slate-400 mt-1 break-all">
        {[e.device, e.browser, e.location, e.ip].filter(Boolean).join(" • ")}
      </p>
      {ack && (
        <button type="button" className="mt-2 text-sm font-black text-purple-700"
          onClick={() => api(`/api/admin/security/events/${e._id}/ack`, { method: "POST", body: "{}" })
            .then(load).catch(err => setMsg(err.message))}>
          <Check size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("দেখেছি বলে চিহ্নিত করুন", "Mark as seen")}
        </button>
      )}
    </div>
  );

  const stat = (label: string, value: any, sub = "") => (
    <div className="bg-white rounded-3xl shadow-sm p-5 min-w-0">
      <p className="text-sm font-bold text-slate-500">{label}</p>
      <p className="text-3xl font-black mt-1">{value}</p>
      {sub && <p className="text-xs text-slate-400 mt-1 break-words">{sub}</p>}
    </div>
  );
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Reveal>
        <h1 className="text-2xl sm:text-3xl font-black"><ShieldCheck size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("নিরাপত্তা ড্যাশবোর্ড", "Security Dashboard")}</h1>
        <p className="text-sm text-slate-500 mt-1">
          {L("ঝুঁকির ঘটনা, সতর্কতা ও অডিট — শুধু অ্যাডমিনের জন্য।", "Risk events, alerts and audit — admin only.")}
          {" "}<button type="button" onClick={load} className="font-black text-purple-700"><RefreshCw size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("আবার লোড", "Reload")}</button>
        </p>
      </Reveal>
      {/* King: each security option opens its OWN webpage section.
          Enable at least one high security: Email 2FA / Authenticator / Face. */}
      <nav aria-label={L("নিরাপত্তা অপশন", "Security options")} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {([
          ["/security/twofa", Mail, L("ইমেইল কোড ও অথেনটিকেটর", "Email Code & Authenticator"), L("লগইনে কোড লাগবে", "Code needed at login")],
          ["/security/face", ScanFace, L("Face দিয়ে যাচাই", "Face Check"), L("মুখ দেখিয়ে যাচাই", "Verify with your face")],
          ["/security/password", KeyIcon, L("পাসওয়ার্ড বদলান", "Change Password"), L("এখনকার → নতুন পাসওয়ার্ড", "Current → new password")],
          ["/security/devices", ShieldCheck, L("ডিভাইস লগইন হিস্ট্রি", "Device Login History"), L("কোন ডিভাইস লগইন আছে, লগআউট করুন", "Logged-in devices, logout any")],
        ] as const).map(([href, Icon, title, sub]) => (
          <Link key={href} href={href}
            className="bg-white rounded-3xl shadow-sm border border-slate-200/70 p-5 min-w-0 hover:shadow-md active:scale-[0.98] transition">
            <Icon size={26} className="text-purple-700" aria-hidden="true" />
            <b className="block mt-3 leading-snug break-words">{title}</b>
            <span className="block text-xs text-slate-500 mt-0.5 break-words">{sub}</span>
            <ChevronRight size={18} aria-hidden="true" className="mt-2 text-purple-600" />
          </Link>
        ))}
      </nav>
      {!data ? (msg
        ? <p className="bg-red-50 text-red-600 rounded-2xl p-4 font-bold">{msg}</p>
        : <div className="bg-white rounded-3xl h-40 animate-pulse" />)
      : (<>
      {msg && <p className="bg-red-50 text-red-600 rounded-2xl p-3 font-bold">{msg}</p>}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {stat(L("২৪ ঘণ্টায় ঘটনা", "Events (24h)"), data.events24h)}
        {stat(L("৭ দিনে ঘটনা", "Events (7d)"), data.events7d,
          Object.entries(data.bySeverity || {}).map(([k, v]) => `${k}: ${v}`).join(" • "))}
        {stat(L("না-দেখা সতর্কতা", "Unseen alerts"), (data.alerts || []).length)}
        {stat(L("অপেক্ষমাণ রিসেট", "Pending resets"), (data.pendingResets || []).length)}
        {stat(L("ইমেইল টু-স্টেপ ব্যবহারকারী", "Email 2FA users"), data.adoption?.email2faUsers ?? 0)}
        {stat(L("অথেনটিকেটর ব্যবহারকারী", "Authenticator users"), data.adoption?.totpUsers ?? 0)}
        {stat(L("ফেস যাচাই ব্যবহারকারী", "Face verification users"), data.adoption?.faceUsers ?? 0,
          data.face?.configured ? data.face.provider
            : L("প্রোভাইডার যুক্ত নেই — চালু হয়নি", "No provider configured — not active"))}
        {stat(L("নিরাপত্তা ইমেইল", "Security email"),
          data.emailConfigured ? <Check size={16} strokeWidth={2.4} aria-hidden="true" className="inline-block shrink-0 text-green-600" /> : <X size={16} strokeWidth={2.4} aria-hidden="true" className="inline-block shrink-0 text-red-600" />,
          data.emailConfigured ? "Brevo" : L("BREVO_API_KEY + EMAIL_FROM লাগবে", "Needs BREVO_API_KEY + EMAIL_FROM"))}
      </div>

      {(data.byType || []).length > 0 && (
        <div className="bg-white rounded-3xl shadow-sm p-5">
          <h2 className="font-black mb-2"><BarChart3 size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("৭ দিনে ঘটনার ধরন", "Event types (7 days)")}</h2>
          <div className="flex flex-wrap gap-2">
            {data.byType.map((x: any) => (
              <span key={x.type} className="bg-purple-50 text-purple-700 text-sm font-bold px-3 py-1.5 rounded-full">
                {x.type}: {x.count}
              </span>
            ))}
          </div>
        </div>
      )}

      <div>
        <h2 className="font-black text-lg mb-2"><Siren size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("সতর্কতা (দেখা হয়নি)", "Alerts (unseen)")}</h2>
        {(data.alerts || []).length === 0
          ? <p className="bg-white rounded-3xl p-6 text-center text-slate-400">{L("কোনো সতর্কতা নেই", "No alerts")}</p>
          : <div className="space-y-2">{data.alerts.map((e: any) => eventRow(e, true))}</div>}
      </div>

      {(data.pendingResets || []).length > 0 && (
        <div>
          <h2 className="font-black text-lg mb-2"><KeyRound size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("অপেক্ষমাণ পাসওয়ার্ড রিসেট", "Pending password resets")}</h2>
          <div className="space-y-2">
            {data.pendingResets.map((r: any) => (
              <div key={r._id} className="bg-white rounded-2xl shadow-sm p-4 text-sm">
                <b className="break-all">{r.user?.name || ""} • {r.target}</b>
                <p className="text-xs text-slate-400 mt-1 break-all">
                  {[r.device, r.browser, r.location, r.ip, fmtDateTime(r.createdAt)]
                    .filter(Boolean).join(" • ")}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {(data.faceAttempts || []).length > 0 && (
        <div>
          <h2 className="font-black text-lg mb-2">{L("Face মেলেনি — প্রমাণের ছবি", "Face failed — evidence photo")}</h2>
          <div className="space-y-2">{data.faceAttempts.map((a: any) => (
            <div key={a.id} className="bg-white rounded-2xl shadow-sm p-4 text-sm">
              <b className="break-all">{a.user?.name || ""} • {a.user?.email || ""} ({a.role})</b>
              <p className="text-xs text-slate-400 mt-1 break-all">{[a.purpose, a.device, a.browser, a.location, a.ip, fmtDateTime(a.createdAt)].filter(Boolean).join(" • ")}</p>
              {a.hasEvidence && <button type="button" className="text-purple-700 font-black mt-1"
                onClick={() => api(`/api/auth/security/face/attempts/${a.id}/image`).then(d => setEvidence({ id: a.id, image: d.data.image })).catch(e => setMsg(e.message))}>
                {L("প্রমাণের ছবি দেখুন", "View evidence photo")}</button>}
              {evidence?.id === a.id && <img decoding="async" src={evidence?.image} alt={L("প্রমাণের ছবি", "Evidence photo")} className="mt-2 w-44 rounded-2xl" />}
            </div>))}</div>
        </div>
      )}

      <div>
        <h2 className="font-black text-lg mb-2"><ReceiptText size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("সাম্প্রতিক নিরাপত্তা ঘটনা", "Recent security events")}</h2>
        <div className="space-y-2">{(data.recent || []).map((e: any) => eventRow(e))}</div>
      </div>

      {(data.audit || []).length > 0 && (
        <div>
          <h2 className="font-black text-lg mb-2"><ScrollText size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("অডিট লগ (লগইন/পাসওয়ার্ড/সেশন)", "Audit log (login/password/session)")}</h2>
          <div className="space-y-2">
            {data.audit.map((a: any) => (
              <div key={a._id} className="bg-white rounded-2xl shadow-sm p-4 text-sm">
                <b>{a.action}</b> • {a.actorName || a.actorEmail || "—"}
                {a.role ? ` (${a.role})` : ""} • {fmtDateTime(a.createdAt)}
                {a.ip ? <span className="text-slate-400 break-all"> • {a.ip}</span> : null}
              </div>
            ))}
          </div>
        </div>
      )}
      </>)}
    </div>
  );
}
