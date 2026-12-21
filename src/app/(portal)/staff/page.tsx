import { getStaffList } from "@/lib/data/staff";
import { getRosterRooms } from "@/lib/data/roster";
import { getStaffDirectoryExtras } from "@/lib/data/staff-directory";
import { getDeadlineAlert } from "@/lib/evidence-deadline";
import { NewStaffButton } from "@/components/staff/new-staff-button";
import { getCurrentProfile } from "@/lib/data/profiles";
import { StaffDirectory } from "@/components/staff/staff-directory";
import type { DirectoryStaff, StaffTool } from "@/components/staff/directory/types";
import { STAFF_CONTRACT_TYPE_LABEL, STAFF_DOCUMENT_CATEGORY_LABEL } from "@/lib/constants";
import { qualificationLabel } from "@/lib/staff-format";
import { requiredDocumentStatus } from "@/lib/staff-required-documents";

export const metadata = { title: "Staff" };

export const dynamic = "force-dynamic";

export default async function StaffPage({
  searchParams,
}: {
  searchParams: { q?: string; status?: string; room?: string; contractType?: string; show?: string; group?: string; sort?: string; dir?: string };
}) {
  // Everyone (active and former) is loaded once and filtered in the
  // browser, so the filters and summary counts always agree. Filters are
  // mirrored into the URL so a filtered view can be bookmarked.
  const [staff, rooms, me] = await Promise.all([getStaffList(), getRosterRooms(), getCurrentProfile()]);
  const extras = await getStaffDirectoryExtras(staff.map((s) => s.id));

  const directory: DirectoryStaff[] = staff.map((s) => {
    const present = extras.categories.get(s.id) ?? new Set<string>();
    const due = (date: string) => getDeadlineAlert(null, date);
    const renewals = [
      ...(extras.expiries.get(s.id) ?? []).map((e) => ({ label: STAFF_DOCUMENT_CATEGORY_LABEL[e.category as keyof typeof STAFF_DOCUMENT_CATEGORY_LABEL] ?? "Document", date: e.expiry })),
      ...(extras.certificates.has(s.id) ? [{ label: "Practising certificate", date: extras.certificates.get(s.id)!.expiry }] : []),
    ]
      .map((r) => ({ ...r, alert: due(r.date) }))
      .filter((r) => r.alert !== null)
      .map((r) => ({ label: r.label, date: r.date, days: r.alert!.days }))
      .sort((a, b) => a.days - b.days);
    const reviewAlert = getDeadlineAlert(s.qualification.next_review_date, null);
    const optionalMissing = [
      !s.email ? "Email" : null,
      !s.mobile_phone ? "Mobile number" : null,
      !s.emergency_contact_name && !s.emergency_contact_phone ? "Emergency contact" : null,
      !s.date_of_birth ? "Date of birth" : null,
      !extras.hasAvailability.has(s.id) ? "Weekly availability" : null,
      (s.contract_type === "permanent" || s.contract_type === "fixed_term") && s.min_hours === null ? "Contracted hours" : null,
    ].filter((x): x is string => Boolean(x));

    return {
      id: s.id,
      fullName: s.full_name,
      role: s.role,
      photoUrl: s.photo_url,
      roomId: s.room_id,
      roomName: s.room_name,
      roomColor: s.room_color,
      contractType: s.contract_type,
      contractLabel: s.contract_type ? STAFF_CONTRACT_TYPE_LABEL[s.contract_type] : null,
      isRelief: s.is_relief,
      status: s.status,
      qualification: qualificationLabel(s.role, s.qualification.qualification_status),
      missingRequired: requiredDocumentStatus(s.qualification.qualification_status, s.contract_type, present).missing.map((c) => STAFF_DOCUMENT_CATEGORY_LABEL[c]),
      renewals,
      review: reviewAlert && s.qualification.next_review_date ? { date: s.qualification.next_review_date, days: reviewAlert.days } : null,
      optionalMissing,
    };
  });

  // Staff tools: each keeps exactly the access it had as a button (the pages check again on the server).
  const isAdmin = me?.role === "admin";
  const tools: StaffTool[] = [
    ...(isAdmin ? [{ key: "safety" as const, label: "Safety checking", href: "/staff/safety-checking" }] : []),
    ...(isAdmin || me?.role === "manager" ? [{ key: "registrations" as const, label: "Registrations", href: "/staff/registrations" }] : []),
    ...(isAdmin ? [{ key: "pay-parity" as const, label: "Pay parity", href: "/staff/pay-parity" }, { key: "import" as const, label: "Import from Smartly", href: "/staff/import" }] : []),
  ];
  const show = searchParams.show;
  const reason = (["documents", "reviews", "missing"] as const).find((v) => v === show) ?? "";

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col">
      <StaffDirectory
        staffList={directory}
        rooms={rooms.map((r) => ({ id: r.id, name: r.name, color: r.color }))}
        tools={tools}
        addButton={<NewStaffButton />}
        initial={{
          q: searchParams.q ?? "",
          room: searchParams.room ?? "",
          contractType: searchParams.contractType ?? "",
          view: searchParams.status === "former" ? "former" : show === "attention" || reason ? "needs" : "active",
          reason,
          group: searchParams.group === "rooms",
          sort: (["room", "type", "qual"] as const).find((v) => v === searchParams.sort) ?? "name",
          desc: searchParams.dir === "desc",
        }}
      />
    </div>
  );
}
