import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { getHandbookAdmin } from "@/lib/data/handbook-admin";
import { HandbookEditor } from "@/components/settings/handbook-editor";

export const metadata = { title: "Whānau handbook" };
export const dynamic = "force-dynamic";

// Settings → Whānau handbook (0144): edit the wording, preview it, publish it to
// earlydesk.nz/handbook, take it down, and see every published version. Manager and admin
// logins. Publishing never sends anything.
export default async function HandbookSettingsPage() {
  const data = await getHandbookAdmin();
  const note = (text: string, attr: string) => <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" {...{ [attr]: "" }}>{text}</p>;
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
      <PageHeader title="Whānau handbook" description="The guide families open from a link or the QR code in the foyer. Edit and preview here; nothing is public until you publish." actions={<Link href="/settings" className="btn-secondary">Settings</Link>} />
      {data.state === "not_authorised" && note("The handbook is only available to manager and admin logins.", "data-handbook-refused")}
      {data.state === "needs_update" && note("The handbook needs the latest database update (0144).", "data-handbook-needs-update")}
      {data.state === "error" && note(`Couldn't load the handbook: ${data.message}`, "data-handbook-error")}
      {data.state === "ready" && <HandbookEditor id={data.id} version={data.version} draft={data.draft} draftIsStarter={data.draftIsStarter} draftSavedAt={data.draftSavedAt} published={data.published} history={data.history} />}
    </div>
  );
}
