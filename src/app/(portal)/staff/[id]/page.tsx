import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getStaffById } from "@/lib/data/staff";
import { getRosterRooms, getRosterWeekByStartDate } from "@/lib/data/roster";
import { getStaffInduction } from "@/lib/data/induction";
import { getStaffInductionTotalItemCount } from "@/lib/staff-induction-checklist";
import {
  updateStaffDetails,
  recordStaffDocumentUpload,
  deleteStaffDocument,
  updateStaffQualification,
  saveStaffAvailability,
} from "@/lib/actions/staff";
import { availabilityFieldsReady, getOneOffChanges } from "@/lib/data/staff-availability";
import { Panel } from "@/components/ui/panel";
import { RecordShell } from "@/components/ui/record-shell";
import { ProfileHeader } from "@/components/staff/profile/profile-header";
import { ProfileNav } from "@/components/staff/profile/profile-nav";
import { StaffOverviewTab } from "@/components/staff/profile/staff-overview-tab";
import { RoleHoursCard, ContactCard, EmergencyCard, FamilyEmailsCard, InductionCard, GeneralNotesCard, PayCard } from "@/components/staff/profile/employment-details";
import Link from "next/link";
import { ProfileTargetButton } from "@/components/staff/profile/profile-nav";
import { tenureText } from "@/lib/staff-profile/employment";
import { DocumentsWorkspace } from "@/components/staff/profile/documents-workspace";
import { MissingDocumentsCard, SafetySummaryCard, PoliceVetCard, type SafetySummary } from "@/components/staff/profile/documents-side";
import { AddQualificationButton, FirstAidActions } from "@/components/staff/profile/qualifications-parts";
import { FirstAidBookedRow } from "@/components/staff/first-aid/booked-row";
import { firstAidState, getStaffFirstAidBookings } from "@/lib/data/first-aid";
import { KIND_LABEL } from "@/lib/safety-checks/status";
import { documentStatus } from "@/lib/staff-format";
import { buildAttention, weekCards, weekRangeLabel, availabilitySummary, longDate, relativeDays, type UpcomingLeave } from "@/lib/staff-profile/overview";
import { visibleGroups, resolveLeaf, type ProfileLeaf } from "@/lib/staff-profile/sections";
import { getStaffLeaveBetween } from "@/lib/data/staff-profile";
import { awaitingVerification, currentCertificate, daysBetween } from "@/lib/registration/rules";
import { StaffEditDrawer } from "@/components/staff/staff-edit-drawer";
import { UpcomingAvailabilityChanges } from "@/components/staff/upcoming-availability-changes";
import { StaffAvailabilitySection } from "@/components/staff/staff-availability-section";
import { StaffQualificationForm } from "@/components/staff/staff-qualification-form";
import { CertificateAlerts } from "@/components/staff/certificate-renewals";
import { RequiredDocumentsPanel } from "@/components/staff/required-documents-panel";
import { SafetyCheckingPanel } from "@/components/staff/safety-checking-panel";
import { getSafetyData, safetyCheckOnFile } from "@/lib/data/safety-checks";
import { PoliceVetPanel } from "@/components/staff/police-vet-panel";
import { RegistrationCard } from "@/components/staff/registration-card";
import { TeachingQualifications } from "@/components/staff/teaching-qualifications";
import { getRegistrationPanel } from "@/lib/data/registration";
import { getPoliceVetPanel, policeVetOnFile } from "@/lib/data/police-vets";
import { StaffGrowthPanel, GrowthAsideActions } from "@/components/staff/staff-growth-panel";
import { getProfileGrowth } from "@/lib/data/growth";
import { StaffNotesPanel } from "@/components/staff/staff-notes-panel";
import { StaffRosterHistory } from "@/components/staff/staff-roster-history";
import { getStaffRosterHistory } from "@/lib/data/roster-history";
import { resolveHistoryRange } from "@/lib/roster-history";
import { AlertIcon, ChevronRightIcon, LinkIcon, LockIcon } from "@/components/icons";
import { StatusPill } from "@/components/ui/status-pill";
import {
  STAFF_CONTRACT_TYPE_LABEL,
  STAFF_DOCUMENT_CATEGORY_LABEL,
  STAFF_LEAVE_TYPE_LABEL,
  STAFF_QUALIFICATION_TAB_DOCUMENT_CATEGORIES,
} from "@/lib/constants";
import { categoriesOnFile, getRequiredDocumentSlots, getOtherDocuments, requiredDocumentStatus } from "@/lib/staff-required-documents";
import { hoursBetweenTimes } from "@/lib/staff-format";
import { mondayOfDateString, nzTodayDateString, teachingCouncilSearchUrl } from "@/lib/utils";
import { STAFF_TAB_TITLES, tabTitle } from "@/lib/page-titles";
import { StaffLeavePanel } from "@/components/staff/staff-leave-panel";
import { getPayrollDetails, getStaffLeaveView } from "@/lib/data/payroll";
import { PayrollDetailsPanel } from "@/components/staff/payroll-details-panel";
import { PayParityProfilePanel } from "@/components/staff/pay-parity-profile-panel";
import { getPayParityView } from "@/lib/data/pay-parity";
import { getStaffLetters } from "@/lib/data/pay-parity-letter";

// The browser tab names the section shown, never the staff member.
export async function generateMetadata({ searchParams }: { searchParams: { tab?: string; week?: string } }) {
  return { title: tabTitle(STAFF_TAB_TITLES, searchParams.tab ?? (searchParams.week ? "roster" : undefined), "overview") };
}

export const dynamic = "force-dynamic";

const TAB_KEYS = ["overview", "employment", "pay", "leave", "roster", "qualifications", "documents", "safety", "growth", "notes"];

export default async function StaffDetailPage({
  params,
  searchParams,
}: {
  params: { id: string };
  /** rh/from/to/week/room are the Roster history tab's dates (week and room
   * come from a name link on the roster). */
  searchParams: { tab?: string; rh?: string; from?: string; to?: string; week?: string; room?: string; cycle?: string };
}) {
  const [staff, rooms, fortnightlyReady] = await Promise.all([getStaffById(params.id), getRosterRooms(), availabilityFieldsReady().catch(() => false)]);
  if (!staff) notFound();

  const today = nzTodayDateString();
  const rosterWeekStart = mondayOfDateString(today);
  const historyRange = resolveHistoryRange(searchParams, today);
  const historyRoomId = searchParams.room && rooms.some((r) => r.id === searchParams.room) ? searchParams.room : null;
  const [induction, rosterWeek, rosterHistory, oneOffs] = await Promise.all([
    getStaffInduction(staff.id),
    getRosterWeekByStartDate(rosterWeekStart),
    getStaffRosterHistory(staff.id, historyRange.from, historyRange.to),
    // One-off availability from today on (0164); earlier changes are in its history.
    getOneOffChanges(today, null, { staffId: staff.id, withNotes: true }).catch(() => ({ list: [], state: "error" as const })),
  ]);

  const accessLevel = staff.accessLevel;
  const firstName = staff.full_name.trim().split(/\s+/)[0];
  // Smartly leave balances (0113): authorised (admin) logins only, like pay.
  const leaveView = accessLevel === "full" ? await getStaffLeaveView(staff.id).catch(() => null) : null;
  // IRD number and bank account (0118): the same admin logins only.
  const payrollDetails = accessLevel === "full" ? await getPayrollDetails(staff.id).catch(() => null) : null;
  // Pay parity (0119): admin only; nothing shown before 0119 or for someone not tracked.
  const payParity = accessLevel === "full" ? await getPayParityView().catch(() => null) : null;
  const payParityTeacher = payParity?.ready ? payParity.teachers.find((t) => t.staffId === staff.id && t.tracked) ?? null : null;
  const payParityLetters = payParityTeacher ? await getStaffLetters(staff.id).catch(() => []) : [];
  // Safety checking (0134): admin logins only.
  const safety = accessLevel === "full" ? await getSafetyData(staff.id).catch(() => null) : null;
  // First aid bookings (managers and admins; read only here, certificates untouched).
  const firstAidReady = (await firstAidState().catch(() => "hidden" as const)) === "ready";
  const firstAidBookings = firstAidReady ? await getStaffFirstAidBookings(staff.id, nzTodayDateString()).catch(() => []) : [];
  const safetyPerson = safety?.state === "ready" ? safety.people.find((p) => p.staffId === staff.id) ?? null : null;
  // Protected Police vet results (0137): the panel for admins; whether one is on file for everyone who sees Documents.
  const [policeVets, vetOnFile, checkOnFile] = await Promise.all([
    accessLevel === "full" ? getPoliceVetPanel(staff.id).catch(() => null) : Promise.resolve(null),
    policeVetOnFile().catch(() => null),
    safetyCheckOnFile().catch(() => null),
  ]);
  // A completed safety check recorded in Earlydesk counts as on file without a PDF (0150).
  const checkRecorded = checkOnFile?.has(staff.id) ?? false;
  const recordedSlots = checkRecorded
    ? {
        safety_check: {
          note:
            accessLevel === "full"
              ? "A completed safety check is recorded in Earlydesk, under Safety checking. No file is needed; you can still upload one."
              : "A completed safety check is recorded in Earlydesk. Safety checking records are admin only.",
          href: accessLevel === "full" ? "?tab=safety#panel-safety-checking" : undefined,
        },
      }
    : {};
  const vetProtected = vetOnFile !== null;
  const vetNotNeeded = staff.qualification.qualification_status === "qualified" && staff.contract_type !== "director";
  // Teaching Council registration (0140): management logins; nothing shown before 0140.
  const registration = await getRegistrationPanel(staff.id).catch(() => null);
  const protectedSlots = vetProtected
    ? {
        police_vet: {
          onFile: vetOnFile.has(staff.id),
          note:
            accessLevel === "full"
              ? "Police vet results are kept in protected storage, under Police vet results. Admin logins only; every view is logged."
              : "Police vet results are kept in protected storage that only admin logins can open.",
          href: accessLevel === "full" ? "?tab=safety#panel-police-vets" : undefined,
        },
      }
    : {};

  // Required vs other documents — the existing rules, split between the
  // Qualifications tab (qualification/registration, first aid) and the
  // Documents tab (everything else).
  // Contracts aren't sent to a restricted viewer at all (see getStaffById),
  // so for them the contract slot is left out rather than shown as
  // "Missing" when it may well be on file.
  const requiredSlots = getRequiredDocumentSlots(
    staff.qualification.qualification_status,
    staff.documents,
    staff.contract_type
  ).filter((s) => accessLevel === "full" || s.category !== "contract");
  const otherDocuments = getOtherDocuments(staff.qualification.qualification_status, staff.documents, staff.contract_type);
  const isQualTab = (c: string) => (STAFF_QUALIFICATION_TAB_DOCUMENT_CATEGORIES as string[]).includes(c);
  const qualificationSlots = requiredSlots.filter((s) => isQualTab(s.category));
  const qualificationOtherDocs = otherDocuments.filter((d) => isQualTab(d.category));

  // Rostered hours this week (NZ week): start-to-finish of each of this
  // person's shifts. null = no roster entered for the week.
  const rosteredHours = rosterWeek
    ? rosterWeek.shifts.filter((s) => s.staff_id === staff.id).reduce((sum, s) => sum + hoursBetweenTimes(s.start_time, s.end_time), 0)
    : null;

  // ---- Overview (staff profile redesign, stage 1) ----
  const tabFor = (c: string): "documents" | "qualifications" => (isQualTab(c) ? "qualifications" : "documents");
  const missingList = requiredDocumentStatus(
    staff.qualification.qualification_status,
    staff.contract_type,
    categoriesOnFile(staff.documents.map((d) => d.category), vetOnFile?.has(staff.id) ?? false, checkRecorded)
  ).missing.filter((c) => accessLevel === "full" || c !== "contract");
  // The newest file in each category: an older, replaced version never raises an alert.
  const newestByCategory = new Map<string, (typeof staff.documents)[number]>();
  for (const d of staff.documents) {
    const had = newestByCategory.get(d.category);
    if (!had || d.uploaded_at > had.uploaded_at) newestByCategory.set(d.category, d);
  }
  const currentCert = registration?.state === "ready" ? currentCertificate(registration.certificates) : null;
  const attention = buildAttention({
    today,
    isActive: staff.status === "active",
    missingDocuments: missingList.map((c) => ({ category: c, label: STAFF_DOCUMENT_CATEGORY_LABEL[c], tab: tabFor(c) })),
    expiringDocuments: Array.from(newestByCategory.values())
      .filter((d) => d.expiry_date)
      .map((d) => ({ category: d.category, label: STAFF_DOCUMENT_CATEGORY_LABEL[d.category], expiry: d.expiry_date as string, tab: tabFor(d.category) })),
    practisingCertificate: currentCert && currentCert.category !== "not_held" ? { expiresOn: currentCert.expiresOn, label: currentCert.category } : undefined,
    certificateLookupFailed: registration === null || registration?.state === "error",
    registrationAwaiting: registration?.state === "ready" && currentCert !== null && currentCert.category !== "not_held" && awaitingVerification(currentCert, registration.checks),
    safety:
      accessLevel !== "full"
        ? undefined
        : safety === null || (safety && safety.state !== "ready" && safety.state !== "needs_update")
          ? null
          : safetyPerson
            ? { status: safetyPerson.status, nextDue: safetyPerson.current?.next_due ?? null, daysLeft: safetyPerson.daysLeft }
            : undefined,
    qualificationReview: staff.qualification.next_review_date,
    induction: { complete: Boolean(induction.completed_at), started: induction.checkedItemKeys.size > 0 },
    contact: { mobile: Boolean(staff.mobile_phone), email: Boolean(staff.email), emergency: Boolean(staff.emergency_contact_name || staff.emergency_contact_phone) },
  });
  const roomName = new Map(rooms.map((r) => [r.id, r.name]));
  const leaveLabel = (t: string) => {
    const l = STAFF_LEAVE_TYPE_LABEL[t as keyof typeof STAFF_LEAVE_TYPE_LABEL] ?? t;
    if (t === "other") return l;
    return t === "unavailable" || t === "day_off" ? l : `${l} leave`;
  };
  const weekEnd = new Date(Date.parse(`${rosterWeekStart}T00:00:00Z`) + 4 * 86400000).toISOString().slice(0, 10);
  const comingEnd = new Date(Date.parse(`${today}T00:00:00Z`) + 56 * 86400000).toISOString().slice(0, 10);
  const leaveRows = await getStaffLeaveBetween(staff.id, rosterWeekStart < today ? rosterWeekStart : today, comingEnd).catch(() => null);
  const ownShifts = (rosterWeek?.shifts ?? []).filter((x) => x.staff_id === staff.id);
  const cards = weekCards(
    rosterWeekStart,
    today,
    ownShifts.map((x) => ({ date: x.shift_date, start: x.start_time, end: x.end_time, room: x.room_id ? roomName.get(x.room_id) ?? null : null })),
    (leaveRows ?? [])
      .filter((l) => l.status === "approved" && l.leave_type !== "ph_worked" && l.start_date <= weekEnd && l.end_date >= rosterWeekStart)
      .map((l) => ({ start: l.start_date, end: l.end_date, label: leaveLabel(l.leave_type), partDay: Boolean(l.start_time) }))
  );
  const upcomingLeave: UpcomingLeave[] | null =
    leaveRows === null
      ? null
      : leaveRows
          .filter((l) => l.end_date >= today && !["unavailable", "day_off", "ph_worked"].includes(l.leave_type))
          .slice(0, 5)
          .map((l) => ({ id: l.id, start: l.start_date, end: l.end_date, type: l.leave_type, status: l.status, partDay: l.start_time && l.end_time ? `${l.start_time.slice(0, 5)}–${l.end_time.slice(0, 5)}` : null }));
  const profileGrowth = await getProfileGrowth(staff.id).catch(() => null);
  const openCycle = staff.growthCycles.find((c) => c.status === "open" && c.review_date);
  const growthDays = openCycle?.review_date ? daysBetween(today, openCycle.review_date) : null;
  const growthReview =
    openCycle?.review_date && growthDays !== null && growthDays <= 56
      ? { date: openCycle.review_date, label: `${growthDays < 0 ? "Was due" : "Due"} ${longDate(openCycle.review_date)} · ${relativeDays(growthDays)}`, overdue: growthDays < 0 }
      : null;

  const inductionTotal = getStaffInductionTotalItemCount();
  const inductionChecked = induction.checkedItemKeys.size;

  const overview = (
    <StaffOverviewTab
      firstName={firstName}
      attention={attention}
      week={{
        label: weekRangeLabel(rosterWeekStart),
        cards,
        rosteredHours,
        status: rosterWeek?.status ?? null,
        needsReview: Boolean(rosterWeek?.needs_review),
        minHours: staff.min_hours,
        rosterHref: `/roster?week=${rosterWeekStart}`,
      }}
      availability={{ ...availabilitySummary(staff.availability), failed: false }}
      leave={upcomingLeave}
      leaveTypeLabel={STAFF_LEAVE_TYPE_LABEL as Record<string, string>}
      growthReview={growthReview}
    />
  );

  const employment = (
    <div className="flex flex-col gap-5">
      {/* On a phone, contact and emergency contact come first (who can I call?). */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <div className="order-2 flex flex-col gap-5 lg:order-1">
          <RoleHoursCard
            values={{
              rosterName: staff.roster_name,
              firstName,
              role: staff.role,
              roomId: staff.room_id,
              roomName: staff.room_name,
              isRelief: staff.is_relief,
              contractType: staff.contract_type,
              minHours: staff.min_hours,
              startDate: staff.start_date,
              endDate: staff.end_date,
            }}
            rooms={rooms.map((r) => ({ id: r.id, name: r.name }))}
            onSave={updateStaffDetails.bind(null, staff.id)}
            tenure={tenureText(staff.start_date, today, staff.end_date)}
            agreement={accessLevel === "full" ? { onFile: staff.documents.some((d) => d.category === "contract") } : null}
          />
          <InductionCard
            staffId={staff.id}
            completedOn={induction.completed_at ?? null}
            checked={inductionChecked}
            total={inductionTotal}
            signedOn={induction.staff_signed_at ?? null}
          />
        </div>
        <div className="order-1 flex flex-col gap-5 lg:order-2">
          <ContactCard email={staff.email} mobile={staff.mobile_phone} dateOfBirth={staff.date_of_birth} onSave={updateStaffDetails.bind(null, staff.id)} today={today} />
          <EmergencyCard
            name={staff.emergency_contact_name}
            relationship={staff.emergency_contact_relationship}
            phone={staff.emergency_contact_phone}
            firstName={firstName}
            onSave={updateStaffDetails.bind(null, staff.id)}
          />
          {registration?.state === "ready" && typeof staff.show_in_family_emails === "boolean" && (
            <FamilyEmailsCard staffId={staff.id} firstName={firstName} on={staff.show_in_family_emails} hasRoom={Boolean(staff.room_id)} hasPhoto={Boolean(staff.photo_storage_path)} />
          )}
        </div>
      </div>
      {accessLevel !== "full" && (
        <p className="flex items-center gap-1.5 text-sm text-charcoal/70" data-pay-restricted>
          <LockIcon className="h-4 w-4" />
          Pay, pay parity and payroll details are only shown to authorised management.
        </p>
      )}
    </div>
  );

  // Pay & payroll (admin logins): pay rate, tax code, pay parity step and payroll details.
  const pay = (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <div className="flex flex-col gap-5">
          {payParityTeacher && payParity ? (
            <div id="panel-pay-parity" className="scroll-mt-6">
              <PayParityProfilePanel t={payParityTeacher} alerts={payParity.alerts} letters={payParityLetters} />
            </div>
          ) : (
            <section className="rounded-[1.25rem] border border-charcoal/10 bg-white px-5 py-5 sm:px-6" id="panel-pay-parity" data-pp-not-tracked>
              <h2 className="text-lg font-semibold text-charcoal">Pay parity</h2>
              <p className="mt-1 text-sm text-charcoal/70">{firstName} isn&apos;t tracked in Pay parity.</p>
              <Link href="/staff/pay-parity" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-lilac-700 hover:underline max-sm:min-h-[44px]">
                Open Pay parity
                <ChevronRightIcon className="h-4 w-4" />
              </Link>
            </section>
          )}
        </div>
        <div className="flex flex-col gap-5">
          <PayCard payRate={staff.pay_rate} taxCode={staff.tax_code} step={staff.qualification.pay_parity_step} recognisedService={staff.qualification.recognised_service} />
          {payrollDetails && <PayrollDetailsPanel staffId={staff.id} ready={payrollDetails.ready} ird={payrollDetails.ird} bank={payrollDetails.bank} />}
          {leaveView && (
            <section className="flex items-center justify-between gap-3 rounded-[1.25rem] border border-charcoal/10 bg-white px-5 py-4 sm:px-6" data-leave-link>
              <div>
                <p className="font-semibold text-charcoal">Leave balances</p>
                <p className="text-sm text-charcoal/70">From Smartly</p>
              </div>
              <ProfileTargetButton variant="link" target={{ kind: "tab", tab: "leave" }}>
                View leave
                <ChevronRightIcon className="h-4 w-4" />
              </ProfileTargetButton>
            </section>
          )}
        </div>
      </div>
      <p className="flex items-start gap-1.5 text-sm text-charcoal/70">
        <LockIcon className="mt-0.5 h-4 w-4 shrink-0" />
        Admin only. Reaching the hours target prompts a review; it doesn&apos;t approve a step change or change pay in Smartly.
      </p>
    </div>
  );

  // ---- Qualifications (stage 3): registration, teaching qualifications, first aid, details and files ----
  const firstAid = newestByCategory.get("first_aid") ?? null;
  const firstAidStatus = firstAid ? documentStatus(firstAid.expiry_date) : null;
  const qualStatusLabel: Record<string, string> = { qualified: "Qualified", studying: "Studying", not_qualified: "Not qualified" };
  const qualifications = (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatusPill tone={staff.qualification.qualification_status === "qualified" ? "ready" : "neutral"}>
          {qualStatusLabel[staff.qualification.qualification_status] ?? "Not recorded"}
        </StatusPill>
        <div className="flex flex-wrap items-center gap-4">
          {payParityTeacher && (
            <ProfileTargetButton variant="link" target={{ kind: "tab", tab: "pay", anchor: "panel-pay-parity" }}>
              View pay parity
              <ChevronRightIcon className="h-4 w-4" />
            </ProfileTargetButton>
          )}
          {registration?.state === "ready" && <AddQualificationButton />}
        </div>
      </div>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <div className="flex flex-col gap-5">
          {registration?.state === "ready" && <RegistrationCard data={registration} />}
          {registration?.state === "needs_update" && (
            <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal/80" data-reg-needs-update>
              Teaching Council registration records need the latest database update (0140).
            </p>
          )}
          {accessLevel === "full" && staff.status === "active" && (
            <Suspense fallback={null}>
              <CertificateAlerts staffId={staff.id} />
            </Suspense>
          )}
          {registration?.state !== "ready" && (
            <a
              href={teachingCouncilSearchUrl(staff.full_name)}
              target="_blank"
              rel="noreferrer"
              className="flex items-start gap-3 rounded-[1.25rem] border border-charcoal/10 bg-white px-5 py-4 text-sm transition-colors hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal"
            >
              <LinkIcon className="mt-0.5 h-4 w-4 shrink-0 text-charcoal" />
              <span>
                <span className="font-medium text-lilac-700">Check {firstName}&apos;s Teaching Council registration ↗</span>
                <span className="mt-0.5 block text-charcoal/70">
                  Opens the Teaching Council register with this name filled in. Compare the result with the records on file.
                </span>
              </span>
            </a>
          )}
        </div>
        <div className="flex flex-col gap-5">
          {registration?.state === "ready" && <TeachingQualifications data={registration} />}
          <section className="rounded-[1.25rem] border border-charcoal/10 bg-white" id="panel-first-aid" data-first-aid>
            <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-5 sm:px-6">
              <h2 className="text-lg font-semibold text-charcoal">First aid</h2>
              {firstAidStatus ? <StatusPill tone={firstAidStatus.tone}>{firstAidStatus.label}</StatusPill> : <StatusPill tone="neutral">Not on file</StatusPill>}
            </div>
            <div className="flex items-baseline justify-between gap-3 border-t border-charcoal/10 px-5 py-3.5 text-[0.95rem] sm:px-6">
              <span className="text-charcoal/70">First aid certificate</span>
              <span className="text-charcoal">{firstAid ? (firstAid.expiry_date ? `Expires ${longDate(firstAid.expiry_date)}` : "No expiry date") : "Not recorded"}</span>
            </div>
            {firstAidBookings.map((b) => <FirstAidBookedRow key={b.id} booking={b} staffId={staff.id} />)}
            <FirstAidActions hasFile={Boolean(firstAid)} bookHref={firstAidReady && staff.status === "active" ? `/staff/first-aid/new?staff=${staff.id}` : null} />
          </section>
          <Panel id="panel-qualification" title="Qualification details" description="Status, level, study and review date" bodyClassName="border-t border-charcoal/10 px-5 py-5">
            <StaffQualificationForm
              qualification={staff.qualification}
              accessLevel={accessLevel}
              onSave={updateStaffQualification.bind(null, staff.id)}
            />
          </Panel>
        </div>
      </div>
      <Panel id="panel-qual-docs" title="Supporting documents" description="Qualification, registration and first aid files. The same files are listed under Documents." bodyClassName="border-t border-charcoal/10 px-5 py-5">
        <RequiredDocumentsPanel
          staffId={staff.id}
          canUseContract={accessLevel === "full"}
          slots={qualificationSlots}
          otherDocuments={qualificationOtherDocs}
          onUpload={recordStaffDocumentUpload.bind(null, staff.id)}
          onDelete={deleteStaffDocument.bind(null, staff.id)}
          otherLabel="First aid and other records"
        />
      </Panel>
      <p className="flex items-start gap-1.5 text-sm text-charcoal/70">
        <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
        Recording a qualification, uploading a document and checking the register are separate actions. None of them verifies the others.
      </p>
    </div>
  );

  // ---- Documents (stage 3): every staff document in one list, with search and filters ----
  const safetySummary: SafetySummary =
    accessLevel !== "full"
      ? { kind: "restricted", recorded: checkRecorded }
      : safetyPerson
        ? {
            kind: "admin",
            status: safetyPerson.status,
            checkType: safetyPerson.current ? KIND_LABEL[safetyPerson.current.kind] : null,
            completedOn: safetyPerson.current?.completed_on ?? null,
            completedBy: safetyPerson.current?.completed_by_name ?? null,
            nextDue: safetyPerson.current?.next_due ?? null,
          }
        : { kind: "unavailable" };
  const documents = (
    <DocumentsWorkspace
      restricted={accessLevel !== "full"}
      missingCount={missingList.length}
      panel={{
        staffId: staff.id,
        canUseContract: accessLevel === "full",
        slots: requiredSlots,
        protectedSlots,
        recordedSlots,
        otherDocuments,
        onUpload: recordStaffDocumentUpload.bind(null, staff.id),
        onDelete: deleteStaffDocument.bind(null, staff.id),
        otherLabel: "Other documents",
      }}
      side={
        <>
          <MissingDocumentsCard missing={missingList.map((c) => ({ category: c, label: STAFF_DOCUMENT_CATEGORY_LABEL[c] }))} />
          {safety?.state !== "needs_update" && <SafetySummaryCard s={safetySummary} />}
          {accessLevel === "full" && policeVets?.state === "ready" && !(vetNotNeeded && policeVets.results.length === 0 && policeVets.legacy.length === 0) && (
            <PoliceVetCard onFile={vetOnFile?.has(staff.id) ?? false} />
          )}
        </>
      }
    />
  );

  // ---- Safety checking (stage 3, admin logins): checks, history, PDFs and Police vet results ----
  const safetyLeaf = (
    <div className="flex flex-col gap-5">
      {safety?.state === "needs_update" && (
        <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal/80" data-safety-needs-update>
          Safety checking records need the latest database update (0134).
        </p>
      )}
      {safetyPerson && safety?.state === "ready" && (
        <SafetyCheckingPanel person={safetyPerson} meName={safety.meName} isDirector={staff.contract_type === "director"} today={safety.today} />
      )}
      {!safetyPerson && safety?.state !== "needs_update" && (
        <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal/80">Couldn&apos;t load safety checking just now. Refresh the page to try again.</p>
      )}
      {/* Qualified teachers are Police vetted by the Teaching Council: no panel unless something is already on file. */}
      {policeVets?.state === "ready" && !(vetNotNeeded && policeVets.results.length === 0 && policeVets.legacy.length === 0) && (
        <PoliceVetPanel staffId={staff.id} name={staff.full_name} data={policeVets} notNeeded={vetNotNeeded} />
      )}
      <p className="flex items-start gap-1.5 text-sm text-charcoal/70">
        <LockIcon className="mt-0.5 h-4 w-4 shrink-0" />
        Admin only. Completed checks and earlier PDFs stay in the history. A document on file never completes a check; only a recorded decision does.
      </p>
    </div>
  );

  const notes = (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <div className="flex flex-col gap-5">
          <GeneralNotesCard notes={staff.notes} onSave={updateStaffDetails.bind(null, staff.id)} />
          <section className="flex items-center justify-between gap-3 rounded-[1.25rem] border border-charcoal/10 bg-white px-5 py-4 sm:px-6">
            <div>
              <p className="font-semibold text-charcoal">Looking for a document?</p>
              <p className="text-sm text-charcoal/70">Search staff records by name or category.</p>
            </div>
            <ProfileTargetButton variant="link" target={{ kind: "tab", tab: "documents" }}>
              View files
              <ChevronRightIcon className="h-4 w-4" />
            </ProfileTargetButton>
          </section>
        </div>
        <section aria-labelledby="confidential-notes-heading" className="rounded-[1.25rem] border border-charcoal/10 bg-white" id="panel-confidential-notes">
          <div className="flex items-center justify-between gap-3 px-5 pb-1 pt-5 sm:px-6">
            <h2 id="confidential-notes-heading" className="text-lg font-semibold text-charcoal">
              Confidential notes
            </h2>
            <LockIcon className="h-4 w-4 text-charcoal/60" />
          </div>
          <p className="px-5 pb-3 text-sm text-charcoal/70 sm:px-6">Only authorised administrators can read these notes.</p>
          <StaffNotesPanel staffId={staff.id} notes={staff.notes_log} accessLevel={accessLevel} />
        </section>
      </div>
      <p className="flex items-start gap-1.5 text-sm text-charcoal/70">
        <LockIcon className="mt-0.5 h-4 w-4 shrink-0" />
        Other viewers see General notes only. Confidential notes, their attachments and how many there are stay private.
      </p>
    </div>
  );

  const contents: Partial<Record<ProfileLeaf, React.ReactNode>> = {
    overview,
    roster: (
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <StaffRosterHistory staffId={staff.id} firstName={firstName} range={historyRange} history={rosterHistory} roomId={historyRoomId} />
        <div className="flex scroll-mt-6 flex-col gap-5">
          <StaffAvailabilitySection availability={staff.availability} onSave={saveStaffAvailability.bind(null, staff.id)} fortnightlyReady={fortnightlyReady} today={today} />
          {oneOffs.state !== "missing" && (
            <UpcomingAvailabilityChanges person={{ id: staff.id, full_name: staff.full_name, photo_url: staff.photo_url }} availability={staff.availability} changes={oneOffs.list} failed={oneOffs.state === "error"} today={today} />
          )}
        </div>
      </div>
    ),
    ...(leaveView
      ? {
          leave: (
            <div className="flex flex-col gap-5">
              <StaffLeavePanel view={leaveView} firstName={firstName} />
            </div>
          ),
        }
      : {}),
    documents,
    ...(accessLevel === "full" ? { safety: safetyLeaf } : {}),
    qualifications,
    employment,
    ...(accessLevel === "full" ? { pay } : {}),
    growth: <StaffGrowthPanel staffId={staff.id} staffName={staff.full_name} roomName={staff.room_name ?? null} cycles={staff.growthCycles} growth={profileGrowth} canManage initialCycleId={searchParams.cycle ?? null} />,
    notes,
  };
  const available = (TAB_KEYS as ProfileLeaf[]).filter((k) => (k !== "leave" || leaveView) && ((k !== "pay" && k !== "safety") || accessLevel === "full"));
  const groups = visibleGroups(available);
  const initialLeaf = resolveLeaf(searchParams.tab ?? (searchParams.week ? "roster" : undefined), available);

  return (
    <RecordShell initialTab={initialLeaf} tabKeys={available} tabTitles={STAFF_TAB_TITLES}>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 sm:gap-8">
        <ProfileHeader
          staffId={staff.id}
          fullName={staff.full_name}
          photoUrl={staff.photo_url}
          status={staff.status}
          subtitle={[
            staff.role ?? "Role not recorded",
            staff.room_name ?? (staff.is_relief ? "Relief" : "No room"),
            ...(staff.contract_type ? [STAFF_CONTRACT_TYPE_LABEL[staff.contract_type]] : []),
          ]}
          mobile={staff.mobile_phone}
          emergency={{ name: staff.emergency_contact_name, relationship: staff.emergency_contact_relationship, phone: staff.emergency_contact_phone }}
        />

        <ProfileNav
          groups={groups}
          contents={contents}
          asides={{
            growth: <GrowthAsideActions canManage />,
            employment: (
              <ProfileTargetButton variant="link" target={{ kind: "tab", tab: "roster" }}>
                Roster history
                <ChevronRightIcon className="h-4 w-4" />
              </ProfileTargetButton>
            ),
          }}
        />

        <p className="flex items-center justify-center gap-1.5 pb-2 text-center text-xs text-charcoal/70">
          Pay, contracts and confidential notes are only shown to authorised management.
        </p>
      </div>

      <StaffEditDrawer
        staffId={staff.id}
        staffName={staff.full_name}
        photoUrl={staff.photo_url}
        rooms={rooms}
        accessLevel={accessLevel}
        onSave={updateStaffDetails.bind(null, staff.id)}
        values={{
          fullName: staff.full_name,
          role: staff.role,
          roomId: staff.room_id,
          isRelief: staff.is_relief,
          contractType: staff.contract_type,
          startDate: staff.start_date,
          endDate: staff.end_date,
          minHours: staff.min_hours,
          payRate: staff.pay_rate,
          taxCode: staff.tax_code,
          email: staff.email,
          mobilePhone: staff.mobile_phone,
          dateOfBirth: staff.date_of_birth,
          emergencyName: staff.emergency_contact_name,
          emergencyPhone: staff.emergency_contact_phone,
          emergencyRelationship: staff.emergency_contact_relationship,
          notes: staff.notes,
        }}
      />
    </RecordShell>
  );
}
