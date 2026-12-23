"use client";
import { useEffect, useState } from "react";
import { api, taka } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { QrCode, Clock } from "lucide-react";
import { optimizedImage } from "@/lib/image";

// Bangla QR manual payment: customer scans the shop QR and pays in their
// bKash/banking app. Order stays Pending/Unpaid until admin verifies the
// money arrived and marks Paid — never auto-Paid.
export function BanglaQrPanel({ total }: { total?: number }) {
  const { t } = useLang();
  const [qr, setQr] = useState<any>(null);
  const [failed, setFailed] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    api("/api/settings/payment-qr").then(d => setQr(d.data)).catch(() => setFailed(true));
  }, []);
  return (
    <div className="text-sm bg-pink-50 border border-pink-200 rounded-2xl p-4 space-y-3">
      <p className="font-black text-pink-700 flex items-center gap-2"><QrCode size={18} aria-hidden="true" />{t("banglaQrTitle")}</p>
      {qr?.configured && qr.imageUrl && !imgFailed ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img decoding="async" src={optimizedImage(qr.imageUrl, 640)} alt="Bangla QR" onError={() => setImgFailed(true)} className="w-56 max-w-full mx-auto rounded-2xl bg-white p-2 shadow" />
          {qr.accountName && <p className="text-center font-bold">{qr.accountName}</p>}
        </>
      ) : (
        <p className="text-center text-slate-500 bg-white rounded-2xl py-8 px-4"><QrCode size={30} className="mx-auto mb-2 text-pink-300" aria-hidden="true" />{t("banglaQrNotAdded")}</p>
      )}
      {total ? <p className="text-center">{t("banglaQrPayAmount")} <b className="text-pink-700 text-lg">{taka(total)}</b></p> : null}
      <ol className="list-decimal ml-5 space-y-1 text-slate-700">
        <li>{t("banglaQrStep1")}</li>
        <li>{t("banglaQrStep2")}</li>
        <li>{t("banglaQrStep3")}</li>
      </ol>
      {qr?.instructions && <p className="bg-white rounded-xl p-3 whitespace-pre-line">{qr.instructions}</p>}
      <p className="text-amber-700 bg-amber-50 rounded-xl p-3 font-medium flex items-start gap-2"><Clock size={16} className="shrink-0 mt-0.5" aria-hidden="true" />{t("banglaQrPending")}</p>
      {failed && <p className="text-red-600">{t("banglaQrLoadFail")}</p>}
    </div>
  );
}
