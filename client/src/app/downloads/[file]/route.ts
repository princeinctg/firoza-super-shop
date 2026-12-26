// King 2026-12-26: website thekei APK install — home page install
// section er download link gula ekhan theke APK file serve kore.
// APK base64-embedded (lib/apk-data) karon snapshot push UTF-8 only.
import { APK_BASE64 as CUSTOMER_APK } from "@/lib/apk-data/customer";
import { APK_BASE64 as ADMIN_APK } from "@/lib/apk-data/admin";
import { APK_BASE64 as OPERATOR_APK } from "@/lib/apk-data/operator";

export const runtime = "nodejs";
export const dynamic = "force-static";

const FILES: Record<string, string> = {
  "firoza-super-shop.apk": CUSTOMER_APK,
  "firoza-admin.apk": ADMIN_APK,
  "firoza-operator.apk": OPERATOR_APK,
};

export function generateStaticParams() {
  return Object.keys(FILES).map((file) => ({ file }));
}

export function GET(_req: Request, { params }: { params: { file: string } }) {
  const b64 = FILES[params.file];
  if (!b64) return new Response("Not found", { status: 404 });
  const bytes = Buffer.from(b64, "base64");
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": `attachment; filename="${params.file}"`,
      "Content-Length": String(bytes.length),
      "Cache-Control": "public, max-age=3600, must-revalidate",
    },
  });
}
