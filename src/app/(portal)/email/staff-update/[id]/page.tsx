import { EmailShell } from "@/components/email/shell/email-shell";
import { EditionEditor } from "@/components/staff-update/editor";
import { NotReady } from "@/components/staff-update/parts";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { getEdition, getPolicyChoices, getStaffUpdateHome } from "@/lib/staff-update/data";

export const metadata = { title: "Staff Update" };
export const dynamic = "force-dynamic";

export default async function EditStaffUpdatePage({ params }: { params: { id: string } }) {
  const [e, home, choices, tests] = await Promise.all([getEdition(params.id), getStaffUpdateHome(), getPolicyChoices().catch(() => null), getAuthorisedTestAddresses().catch(() => [])]);
  return (
    <EmailShell tab="staff-update">
      {e.kind !== "ok" ? <NotReady kind={e.kind} /> : home.kind !== "ok" ? <NotReady kind={home.kind} /> : <EditionEditor key={e.data.row.id} data={e.data} choices={choices} managers={home.data.managers} me={home.data.me} canApprove={home.data.canApprove} today={home.data.today} testAddresses={tests} />}
    </EmailShell>
  );
}
