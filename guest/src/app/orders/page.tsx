import { redirect } from "next/navigation";
// Guest storefront: no account needed.
export default function Page() { redirect("/track"); }
