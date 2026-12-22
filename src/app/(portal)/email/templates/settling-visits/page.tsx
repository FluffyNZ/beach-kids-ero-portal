import { EmailShell } from "@/components/email/shell/email-shell";
import { BackLink } from "@/components/email/shell/back-link";
import { Chooser } from "@/components/email/templates/chooser";
import { isManagementLogin } from "@/lib/data/profiles";
import { createClient } from "@/lib/supabase/server";
import { notFound } from "next/navigation";

export const metadata = { title: "Updated settling visits" };
export const dynamic = "force-dynamic";

// Email → Templates → Updated settling visits: choose a family. The link
// carries the update, so this never opens an ordinary welcome by mistake.
export default async function SettlingVisitsChooserPage() {
  if (!(await isManagementLogin())) notFound();
  const db = createClient() as any;
  const { data: kids } = await db.from("children").select("id, full_name, preferred_name, bill_payer_id, status").eq("status", "active").not("bill_payer_id", "is", null).is("archived_at", null);
  const payerIds = Array.from(new Set(((kids ?? []) as any[]).map((k) => k.bill_payer_id)));
  const { data: payers } = payerIds.length ? await db.from("bill_payers").select("id, full_name").in("id", payerIds) : { data: [] };
  const first = (k: any) => String(k.preferred_name || k.full_name || "").trim().split(/\s+/)[0];
  const rows = ((payers ?? []) as any[])
    .map((p) => ({
      id: p.id,
      title: String(p.full_name ?? "Family"),
      detail: ((kids ?? []) as any[]).filter((k) => k.bill_payer_id === p.id).map(first).join(", "),
      href: `/children/welcome?family=${p.id}&update=1`,
    }))
    .sort((a, b) => a.title.localeCompare(b.title));
  return (
    <EmailShell tab="templates" title="Updated settling visits" description="Choose a family. It uses the latest visits from each child's Settling-in Plan.">
      <BackLink href="/email/templates" label="Templates" />
      <Chooser rows={rows} label="Search families or children" empty="No current families." />
    </EmailShell>
  );
}
