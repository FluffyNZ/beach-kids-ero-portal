import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getInboxStatus } from "@/lib/data/inbox";
import { EMAIL_TABS, emailTabHref, type EmailTab } from "@/lib/email/routes";

export const metadata = { title: "Email" };
export const dynamic = "force-dynamic";

// Email opens the view that's most useful to this login: an explicit link
// wins; otherwise the last view they used (if they can still use it);
// otherwise Inbox when they have a connected Business Inbox, or Drafts.
export default async function EmailPage({ searchParams }: { searchParams: { childId?: string; view?: string; notice?: string } }) {
  if (searchParams.childId) redirect(`/email/compose?childId=${encodeURIComponent(searchParams.childId)}`);
  const inbox = await getInboxStatus().catch(() => null);
  const usable = (t: string): t is EmailTab => (EMAIL_TABS as readonly string[]).includes(t) && (t !== "inbox" || inbox !== null);
  if (searchParams.view && usable(searchParams.view)) redirect(`${emailTabHref(searchParams.view)}${searchParams.notice === "returned" ? "?notice=returned" : ""}`);
  const last = cookies().get("ed_email_tab")?.value ?? "";
  if (usable(last)) redirect(emailTabHref(last));
  redirect(emailTabHref(inbox && inbox.state === "ok" ? "inbox" : "drafts"));
}
