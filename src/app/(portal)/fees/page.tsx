import { redirect } from "next/navigation";

export const metadata = { title: "Fees" };

// /fees is a friendly shortcut — the Fees pages live at their original
// /finances/... addresses so existing links keep working.
export default function FeesShortcut() {
  redirect("/finances/fees");
}
