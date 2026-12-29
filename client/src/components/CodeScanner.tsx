"use client";
// King 2026-12-29: barcode/QR scanner. BarcodeDetector (Chrome/Android)
// live camera scan; unsupported browser/WebView -> photo decode attempt +
// manual code entry fallback. Never fakes a scan result.
import { useEffect, useId, useRef, useState } from "react";
import { ScanBarcode, Keyboard, Loader2, X, Camera, ImagePlus } from "lucide-react";

const FORMATS = ["qr_code", "ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "codabar", "data_matrix", "aztec", "pdf417"];

// King correction 2026-12-29: ONE tap, ONE view, no option menu. Camera
// auto-starts, auto-detects barcode/QR live, and the same view has a
// photo capture/search button (+ upload/manual fallback in same sheet).
export default function CodeScanner({ lang = "bn", onCode, onCapture }: {
  lang?: string; kind?: "barcode" | "qr"; onCode: (raw: string) => void;
  onCapture?: (file: File) => void;
}) {
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<any>(null);
  const doneRef = useRef(false);
  const [state, setState] = useState<"idle" | "starting" | "scanning" | "unsupported" | "denied">("idle");
  const [manual, setManual] = useState("");
  const manualId = useId();

  const stop = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
  };
  useEffect(() => { start(); return stop; }, []); // auto camera, no menu/start tap

  const finish = (raw: string) => {
    if (doneRef.current || !raw) return;
    doneRef.current = true;
    stop(); setState("idle");
    try { navigator.vibrate?.(80); } catch {}
    onCode(raw);
  };

  const start = async () => {
    doneRef.current = false;
    const Detector = (window as any).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) { setState("unsupported"); return; }
    setState("starting");
    try {
      let formats = FORMATS;
      try {
        const supported: string[] = await Detector.getSupportedFormats?.() || [];
        if (supported.length) formats = FORMATS.filter(f => supported.includes(f));
      } catch {}
      const detector = new Detector({ formats });
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) { stop(); return; }
      video.srcObject = stream;
      await video.play().catch(() => {});
      setState("scanning");
      timerRef.current = setInterval(async () => {
        if (doneRef.current || !videoRef.current || videoRef.current.readyState < 2) return;
        try {
          const codes = await detector.detect(videoRef.current);
          const raw = codes?.[0]?.rawValue;
          if (raw) finish(String(raw));
        } catch {}
      }, 350);
    } catch {
      stop(); setState("denied");
    }
  };

  const capture = () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || !onCapture) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 1280; canvas.height = video.videoHeight || 720;
    canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(b => { if (b) { stop(); onCapture(new File([b], "camera.jpg", { type: "image/jpeg" })); } }, "image/jpeg", 0.9);
  };
  const uploadRef = useRef<HTMLInputElement>(null);

  return (
    <div className="mt-4">
      <div className="relative rounded-2xl overflow-hidden bg-black aspect-[4/3] grid place-items-center">
        <video ref={videoRef} playsInline muted className="absolute inset-0 w-full h-full object-cover" />
        {state === "scanning" && (
          <div aria-hidden="true" className="absolute inset-x-8 top-1/2 h-0.5 bg-red-500 shadow-[0_0_12px_rgba(239,68,68,.9)] animate-pulse" />
        )}
        {state !== "scanning" && (
          <div className="relative text-center text-white p-4">
            <ScanBarcode size={44} className="mx-auto text-purple-300" aria-hidden="true" />
            <p className="font-bold mt-2">
              {L("বারকোড/QR ধরলেই নিজে স্ক্যান হবে, অথবা ছবি তুলে খুঁজুন", "Barcode/QR scans automatically — or take a photo to search")}
            </p>
            {(state === "unsupported" || state === "denied") && (
              <p className="text-sm text-purple-200 mt-1" role="alert">
                {state === "denied"
                  ? L("ক্যামেরার অনুমতি পাওয়া যায়নি — নিচে কোড লিখে দিন।", "Camera permission not granted — type the code below.")
                  : L("এই ব্রাউজারে লাইভ ক্যামেরা চলে না — ছবি আপলোড করুন বা কোড লিখুন।", "Live camera is not supported here — upload a photo or type the code.")}
              </p>
            )}
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2 mt-3">
        {state === "scanning" && onCapture && (
          <button type="button" onClick={capture}
            className="grad text-white rounded-full px-5 min-h-11 font-black inline-flex items-center gap-2">
            <Camera size={18} aria-hidden="true" />{L("ছবি তুলে খুঁজুন", "Take photo & search")}
          </button>
        )}
        {onCapture && (
          <>
            <input ref={uploadRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only absolute opacity-0 pointer-events-none"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { stop(); onCapture(f); } }} />
            <button type="button" onClick={() => uploadRef.current?.click()}
              className="border-2 border-purple-300 text-purple-700 rounded-full px-4 min-h-11 font-bold inline-flex items-center gap-1.5">
              <ImagePlus size={16} aria-hidden="true" />{L("ছবি আপলোড", "Upload photo")}
            </button>
          </>
        )}
        {state === "scanning" ? (
          <button type="button" onClick={() => { stop(); setState("idle"); }}
            className="border-2 border-red-200 text-red-600 rounded-full px-4 min-h-11 font-bold inline-flex items-center gap-1.5">
            <X size={16} aria-hidden="true" />{L("ক্যামেরা বন্ধ", "Stop camera")}
          </button>
        ) : (
          <button type="button" onClick={start} disabled={state === "starting"}
            className="grad text-white rounded-full px-5 min-h-11 font-black inline-flex items-center gap-2 disabled:opacity-60">
            {state === "starting" ? <Loader2 size={18} className="animate-spin" /> : <ScanBarcode size={18} aria-hidden="true" />}
            {state === "starting" ? L("ক্যামেরা খুলছে…", "Opening camera…") : L("ক্যামেরা আবার চালু", "Restart camera")}
          </button>
        )}
      </div>
      <form className="flex gap-2 mt-3" onSubmit={(e) => {
        e.preventDefault();
        const code = manual.trim();
        if (!code) return;
        // Manual entry may follow a scan / a previous manual entry:
        // reset the one-shot guard so a second code is accepted.
        doneRef.current = false;
        setManual("");
        finish(code);
      }}>
        <label className="sr-only" htmlFor={manualId}>{L("কোড লিখুন", "Type code")}</label>
        <input id={manualId} value={manual} onChange={e => setManual(e.target.value)}
          inputMode="text" autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
          placeholder={L("অথবা বারকোড / SKU লিখুন", "Or type the barcode / SKU")}
          className="flex-1 min-w-0 border-2 border-purple-200 rounded-full px-4 min-h-11 outline-none focus:border-purple-500" />
        <button type="submit" className="border-2 border-purple-300 text-purple-700 rounded-full px-4 min-h-11 font-bold inline-flex items-center gap-1.5 shrink-0">
          <Keyboard size={16} aria-hidden="true" />{L("খুঁজুন", "Find")}
        </button>
      </form>
    </div>
  );
}
