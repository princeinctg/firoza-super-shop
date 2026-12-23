import { redirect } from "next/navigation";
export const dynamic = "force-dynamic";
// Guest storefront: no account needed.
export default function Page() { redirect("/track"); }
