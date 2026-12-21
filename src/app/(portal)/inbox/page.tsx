import { redirect } from "next/navigation";
import { legacyInboxHref } from "@/lib/email/routes";

export const dynamic = "force-dynamic";

// Business Inbox now lives in Email (Email redesign). Old links and
// bookmarks still work: they land on the same place in Email → Inbox.
export default function OldInbox({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  redirect(legacyInboxHref("", searchParams));
}
