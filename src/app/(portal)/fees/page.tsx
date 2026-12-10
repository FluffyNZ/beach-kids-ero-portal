import { redirect } from "next/navigation";

// /fees is a friendly shortcut — the Fees pages live at their original
// /finances/... addresses so existing links keep working.
export default function FeesShortcut() {
  redirect("/finances/fees");
}
