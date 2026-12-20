import Link from "next/link";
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
import { availabilityFieldsReady } from "@/lib/data/staff-availability";
import { Panel } from "@/components/ui/panel";
import { StatusPill } from "@/components/ui/status-pill";
import { RecordShell, RecordTabs, RecordEditButton } from "@/components/ui/record-shell";
import { StaffAvatar } from "@/components/staff/staff-avatar";
import { StaffEditDrawer } from "@/components/staff/staff-edit-drawer";
import { StaffActionsMenu } from "@/components/staff/staff-actions-menu";
import { StaffEmploymentPanel, StaffContactPanel, StaffRenewalsPanel, type RenewalItem } from "@/components/staff/staff-overview";
import { StaffAvailabilitySection } from "@/components/staff/staff-availability-section";
import { StaffDocumentsSummary } from "@/components/staff/staff-documents-summary";
import { StaffQualificationsSummary } from "@/components/staff/staff-qualifications-summary";
import { StaffGrowthSummary } from "@/components/staff/staff-growth-summary";
import { StaffQualificationForm } from "@/components/staff/staff-qualification-form";
import { CertificateAlerts } from "@/components/staff/certificate-renewals";
import { RequiredDocumentsPanel } from "@/components/staff/required-documents-panel";
import { SafetyCheckingPanel } from "@/components/staff/safety-checking-panel";
import { getSafetyData, safetyCheckOnFile } from "@/lib/data/safety-checks";
import { PoliceVetPanel } from "@/components/staff/police-vet-panel";
import { RegistrationCard } from "@/components/staff/registration-card";
import { RegistrationSummary } from "@/components/staff/registration-summary";
import { FamilyEmailToggle } from "@/components/staff/family-email-toggle";
import { TeachingQualifications } from "@/components/staff/teaching-qualifications";
import { getRegistrationPanel } from "@/lib/data/registration";
import { getPoliceVetPanel, policeVetOnFile } from "@/lib/data/police-vets";
import { StaffGrowthPanel } from "@/components/staff/staff-growth-panel";
import { StaffNotesPanel } from "@/components/staff/staff-notes-panel";
import { StaffRosterHistory } from "@/components/staff/staff-roster-history";
import { getStaffRosterHistory } from "@/lib/data/roster-history";
import { resolveHistoryRange } from "@/lib/roster-history";
import { ChevronRightIcon, EditIcon, LinkIcon, MailIcon } from "@/components/icons";
import {
  STAFF_CONTRACT_TYPE_LABEL,
  STAFF_DOCUMENT_CATEGORY_LABEL,
  STAFF_QUALIFICATION_TAB_DOCUMENT_CATEGORIES,
} from "@/lib/constants";
import { categoriesOnFile, getRequiredDocumentSlots, getOtherDocuments, requiredDocumentStatus } from "@/lib/staff-required-documents";
import { getDeadlineAlert } from "@/lib/evidence-deadline";
import { alertWords, documentStatus, hoursBetweenTimes } from "@/lib/staff-format";
import { formatNzDate } from "@/lib/child-format";
import { formatDate, mondayOfDateString, nzTodayDateString, teachingCouncilSearchUrl } from "@/lib/utils";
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

const TAB_KEYS = ["overview", "employment", "leave", "roster", "qualifications", "documents", "growth", "notes"];

export default async function StaffDetailPage({
  params,
  searchParams,
}: {
  params: { id: string };
  /** rh/from/to/week/room are the Roster history tab's dates (week and room
   * come from a name link on the roster). */
  searchParams: { tab?: string; rh?: string; from?: string; to?: string; week?: string; room?: string };
}) {
  const [staff, rooms, fortnightlyReady] = await Promise.all([getStaffById(params.id), getRosterRooms(), availabilityFieldsReady().catch(() => false)]);
  if (!staff) notFound();

  const today = nzTodayDateString();
  const rosterWeekStart = mondayOfDateString(today);
  const historyRange = resolveHistoryRange(searchParams, today);
  const historyRoomId = searchParams.room && rooms.some((r) => r.id === searchParams.room) ? searchParams.room : null;
  const [induction, rosterWeek, rosterHistory] = await Promise.all([
    getStaffInduction(staff.id),
    getRosterWeekByStartDate(rosterWeekStart),
    getStaffRosterHistory(staff.id, historyRange.from, historyRange.to),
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
          href: accessLevel === "full" ? "#panel-safety-checking" : undefined,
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
          href: accessLevel === "full" ? "#panel-police-vets" : undefined,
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
  const documentsSlots = requiredSlots.filter((s) => !isQualTab(s.category));
  const documentsOtherDocs = otherDocuments.filter((d) => !isQualTab(d.category));
  // The same calculation the Staff list uses (a restricted viewer isn't sent
  // contracts, so that slot is left out for them, as above).
  const missingRequired = requiredDocumentStatus(
    staff.qualification.qualification_status,
    staff.contract_type,
    categoriesOnFile(staff.documents.map((d) => d.category), vetOnFile?.has(staff.id) ?? false, checkRecorded)
  ).missing.filter((c) => accessLevel === "full" || c !== "contract").length;

  // Rostered hours this week (NZ week): start-to-finish of each of this
  // person's shifts. null = no roster entered for the week.
  const rosteredHours = rosterWeek
    ? rosterWeek.shifts.filter((s) => s.staff_id === staff.id).reduce((sum, s) => sum + hoursBetweenTimes(s.start_time, s.end_time), 0)
    : null;

  // Upcoming renewals — qualification review date and document expiries
  // inside the existing 90-day window (getDeadlineAlert).
  const renewals: (RenewalItem & { days: number })[] = [];
  const reviewAlert = getDeadlineAlert(staff.qualification.next_review_date, null);
  if (reviewAlert) renewals.push({ label: "Qualification / registration review", when: alertWords(reviewAlert), tone: reviewAlert.tone, days: reviewAlert.days });
  staff.documents.forEach((d) => {
    const alert = getDeadlineAlert(null, d.expiry_date);
    if (alert) {
      const status = documentStatus(d.expiry_date);
      renewals.push({ label: STAFF_DOCUMENT_CATEGORY_LABEL[d.category], when: status.label, tone: status.tone, days: alert.days });
    }
  });
  renewals.sort((a, b) => a.days - b.days);

  const inductionTotal = getStaffInductionTotalItemCount();
  const inductionChecked = induction.checkedItemKeys.size;

  const overview = (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
      <div className="flex flex-col gap-5">
        <StaffEmploymentPanel
          staff={staff}
          rosteredHours={rosteredHours}
          rosterWeekStart={rosterWeekStart}
          rosterWeekStatus={rosterWeek?.status ?? null}
          showHistoryLink
        />
        <StaffContactPanel staff={staff} />
        {registration?.state === "ready" && typeof staff.show_in_family_emails === "boolean" && (
          <FamilyEmailToggle staffId={staff.id} firstName={firstName} on={staff.show_in_family_emails} hasRoom={Boolean(staff.room_id)} hasPhoto={Boolean(staff.photo_storage_path)} />
        )}
        <StaffAvailabilitySection availability={staff.availability} onSave={saveStaffAvailability.bind(null, staff.id)} fortnightlyReady={fortnightlyReady} today={nzTodayDateString()} />
      </div>
      <div className="flex flex-col gap-5">
        {registration?.state === "ready" && <RegistrationSummary data={registration} />}
        <StaffQualificationsSummary
          role={staff.role}
          qualification={staff.qualification}
          slots={qualificationSlots}
          otherDocuments={qualificationOtherDocs}
        />
        <StaffRenewalsPanel items={renewals} />
        <StaffDocumentsSummary documents={staff.documents} missingRequired={missingRequired} />
        <StaffGrowthSummary cycles={staff.growthCycles} />
      </div>
    </div>
  );

  const employment = (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
      <StaffEmploymentPanel staff={staff} rosteredHours={rosteredHours} rosterWeekStart={rosterWeekStart} rosterWeekStatus={rosterWeek?.status ?? null} />
      <div className="flex flex-col gap-5">
        <Panel
          id="panel-pay"
          title="Pay and pay parity"
          description="Restricted to authorised management"
          bodyClassName="border-t border-charcoal/10"
        >
          {accessLevel === "full" ? (
            <dl className="divide-y divide-charcoal/10">
              {[
                ["Pay rate", staff.pay_rate !== null ? `$${staff.pay_rate.toFixed(2)} an hour` : null, "Edit profile"],
                ["Tax code", staff.tax_code, "Edit profile"],
                ["Pay parity step", staff.qualification.pay_parity_step, "Qualifications tab"],
                ["Recognised service", staff.qualification.recognised_service, "Qualifications tab"],
              ].map(([label, value, where]) => (
                <div key={label as string} className="grid grid-cols-[9rem_1fr] gap-3 px-5 py-2.5 text-sm sm:grid-cols-[11rem_1fr]">
                  <dt className="text-charcoal/70">{label}</dt>
                  <dd className="text-charcoal">
                    {value ?? <span className="text-charcoal/70">Not recorded</span>}
                    <span className="block text-xs text-charcoal/60">Edited in {where}</span>
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="px-5 py-4 text-sm text-charcoal/70">
              Pay, pay parity and recognised service are only shown to authorised management.
            </p>
          )}
        </Panel>

        <Panel id="panel-induction" title="Induction" bodyClassName="border-t border-charcoal/10 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              {induction.completed_at ? (
                <StatusPill tone="ready">Complete</StatusPill>
              ) : inductionChecked > 0 ? (
                <StatusPill tone="attention">In progress</StatusPill>
              ) : (
                <StatusPill tone="neutral">Not started</StatusPill>
              )}
              <p className="mt-1.5 text-sm text-charcoal">
                {inductionChecked} of {inductionTotal} items ticked
                {induction.staff_signed_at && <span className="text-charcoal/70"> · signed {formatNzDate(induction.staff_signed_at)}</span>}
              </p>
              <p className="mt-0.5 text-xs text-charcoal/70">The Induction Pack for Kaiako — policies, forms and health and safety, signed at the end.</p>
            </div>
            <Link href={`/staff/${staff.id}/induction`} className="btn-secondary">
              {inductionChecked > 0 ? "Continue induction" : "Start induction"}
            </Link>
          </div>
        </Panel>
      </div>
    </div>
  );

  const qualifications = (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <div className="flex flex-col gap-5">
        {accessLevel === "full" && staff.status === "active" && (
          <Suspense fallback={null}>
            <CertificateAlerts staffId={staff.id} />
          </Suspense>
        )}
        {registration?.state === "ready" && <RegistrationCard data={registration} />}
        {registration?.state === "ready" && <TeachingQualifications data={registration} />}
        {registration?.state === "needs_update" && (
          <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal/80" data-reg-needs-update>
            Teaching Council registration records need the latest database update (0140).
          </p>
        )}
        <Panel id="panel-qualification" title="Qualification and pay parity" bodyClassName="border-t border-charcoal/10 px-5 py-5">
          <StaffQualificationForm
            qualification={staff.qualification}
            accessLevel={accessLevel}
            onSave={updateStaffQualification.bind(null, staff.id)}
          />
        </Panel>
        {payParityTeacher && payParity && <PayParityProfilePanel t={payParityTeacher} alerts={payParity.alerts} letters={payParityLetters} />}
        {registration?.state !== "ready" && <a
          href={teachingCouncilSearchUrl(staff.full_name)}
          target="_blank"
          rel="noreferrer"
          className="flex items-start gap-3 rounded-2xl border border-charcoal/10 bg-white px-5 py-4 text-sm transition-colors hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal"
        >
          <LinkIcon className="mt-0.5 h-4 w-4 shrink-0 text-charcoal" />
          <span>
            <span className="font-medium text-lilac-700">Check {firstName}&apos;s Teaching Council registration ↗</span>
            <span className="mt-0.5 block text-charcoal/70">
              Opens the Teaching Council register with this name filled in. Compare the result with the records on file.
            </span>
          </span>
        </a>}
      </div>
      <Panel id="panel-qual-docs" title="Qualification and first aid records" bodyClassName="border-t border-charcoal/10 px-5 py-5">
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
    </div>
  );

  const documents = (
    <div className="flex flex-col gap-4">
      {accessLevel !== "full" && (
        <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal/80">
          Contracts are restricted to authorised management, so any on file aren&apos;t listed for your account.
        </p>
      )}
      {safetyPerson && safety?.state === "ready" && (
        <SafetyCheckingPanel person={safetyPerson} meName={safety.meName} isDirector={staff.contract_type === "director"} today={safety.today} />
      )}
      {/* Qualified teachers are Police vetted by the Teaching Council: no panel unless something is already on file. */}
      {policeVets?.state === "ready" && !(vetNotNeeded && policeVets.results.length === 0 && policeVets.legacy.length === 0) && (
        <PoliceVetPanel staffId={staff.id} name={staff.full_name} data={policeVets} notNeeded={vetNotNeeded} />
      )}
      {safety?.state === "needs_update" && (
        <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal/80" data-safety-needs-update>
          Safety checking records need the latest database update (0134).
        </p>
      )}
      <Panel
        id="panel-documents"
        title="Documents"
        description="Required documents follow this person's employment type and qualification status."
        bodyClassName="border-t border-charcoal/10 px-5 py-5"
      >
        <RequiredDocumentsPanel
          staffId={staff.id}
          canUseContract={accessLevel === "full"}
          slots={documentsSlots}
          protectedSlots={protectedSlots}
          recordedSlots={recordedSlots}
          otherDocuments={documentsOtherDocs}
          onUpload={recordStaffDocumentUpload.bind(null, staff.id)}
          onDelete={deleteStaffDocument.bind(null, staff.id)}
        />
      </Panel>
    </div>
  );

  const notes = (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <Panel
        id="panel-general-notes"
        title="General notes"
        description="Visible to anyone with access"
        headerAction={<RecordEditButton variant="link">Edit</RecordEditButton>}
        bodyClassName="border-t border-charcoal/10 px-5 py-4"
      >
        {staff.notes ? (
          <p className="whitespace-pre-line break-words text-sm text-charcoal">{staff.notes}</p>
        ) : (
          <p className="text-sm text-charcoal/70">No general notes recorded.</p>
        )}
      </Panel>
      <section aria-labelledby="confidential-notes-heading" className="flex flex-col gap-3">
        <div>
          <h2 id="confidential-notes-heading" className="text-base font-semibold text-charcoal">
            Confidential notes
          </h2>
          <p className="text-sm text-charcoal/70">Restricted to authorised management.</p>
        </div>
        <StaffNotesPanel staffId={staff.id} notes={staff.notes_log} accessLevel={accessLevel} />
      </section>
    </div>
  );

  const tabs = [
    { key: "overview", label: "Overview", content: overview },
    { key: "employment", label: "Employment", content: employment },
    ...(leaveView
      ? [
          {
            key: "leave",
            label: "Leave",
            content: (
              <div className="flex flex-col gap-5">
                {payrollDetails && <PayrollDetailsPanel staffId={staff.id} ready={payrollDetails.ready} ird={payrollDetails.ird} bank={payrollDetails.bank} />}
                <StaffLeavePanel view={leaveView} firstName={firstName} />
              </div>
            ),
          },
        ]
      : []),
    {
      key: "roster",
      label: "Roster history",
      content: (
        <StaffRosterHistory staffId={staff.id} firstName={firstName} range={historyRange} history={rosterHistory} roomId={historyRoomId} />
      ),
    },
    { key: "qualifications", label: "Qualifications", content: qualifications },
    { key: "documents", label: "Documents", count: staff.documents.length || undefined, content: documents },
    { key: "growth", label: "Professional growth", count: staff.growthCycles.length || undefined, content: <StaffGrowthPanel staffId={staff.id} cycles={staff.growthCycles} /> },
    { key: "notes", label: "Notes", count: accessLevel === "full" ? staff.notes_log.length || undefined : undefined, content: notes },
  ];

  return (
    <RecordShell initialTab={searchParams.tab ?? (searchParams.week ? "roster" : "overview")} tabKeys={TAB_KEYS.filter((k) => k !== "leave" || leaveView)} tabTitles={STAFF_TAB_TITLES}>
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-charcoal/70">
          <Link href="/staff" className="rounded hover:text-charcoal hover:underline">
            Staff
          </Link>
          <ChevronRightIcon className="h-3.5 w-3.5" />
          <span aria-current="page" className="font-medium text-charcoal">
            {staff.full_name}
          </span>
        </nav>

        <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <StaffAvatar fullName={staff.full_name} photoUrl={staff.photo_url} size="xl" decorative />
            <div className="min-w-0">
              <h1 className="break-words text-2xl font-semibold tracking-tight text-charcoal md:text-[1.75rem]">{staff.full_name}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-charcoal/70">
                <span>{staff.role ?? "Role not recorded"}</span>
                <span aria-hidden="true">·</span>
                <span>{staff.room_name ?? (staff.is_relief ? "Relief" : "No room")}</span>
                {staff.contract_type && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{STAFF_CONTRACT_TYPE_LABEL[staff.contract_type]}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <StatusPill tone={staff.status === "active" ? "ready" : "neutral"}>
                  {staff.status === "active" ? "Active" : "Former staff"}
                </StatusPill>
              </p>
              {staff.start_date && <p className="mt-1 text-xs text-charcoal/70">Started {formatDate(staff.start_date)}</p>}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <RecordEditButton>
              <EditIcon className="h-4 w-4" />
              Edit profile
            </RecordEditButton>
            <Link href={`/email/compose?staffId=${staff.id}`} className="btn-secondary">
              <MailIcon className="h-4 w-4" />
              Email staff
            </Link>
            <StaffActionsMenu staffId={staff.id} fullName={staff.full_name} status={staff.status} />
          </div>
        </header>

        <RecordTabs tabs={tabs} label="Staff profile sections" />

        <p className="pb-2 text-center text-xs text-charcoal/70">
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
