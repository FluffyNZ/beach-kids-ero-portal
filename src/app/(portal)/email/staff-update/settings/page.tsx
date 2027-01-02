import { EmailShell } from "@/components/email/shell/email-shell";
import { NotReady } from "@/components/staff-update/parts";
import { UpdateSettings } from "@/components/staff-update/settings";
import { getOccasions, getStaffUpdateHome } from "@/lib/staff-update/data";

export const metadata = { title: "Staff Update settings" };
export const dynamic = "force-dynamic";

export default async function StaffUpdateSettingsPage() {
  const [home, occ] = await Promise.all([getStaffUpdateHome(), getOccasions()]);
  return <EmailShell tab="staff-update">{home.kind === "ok" ? <UpdateSettings d={home.data} occasions={occ.kind === "ok" ? occ.data : null} /> : <NotReady kind={home.kind} />}</EmailShell>;
}
