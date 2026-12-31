import Link from "next/link";
import { getHolidayState, getFamilyNoFeeWeeks } from "@/lib/data/holiday-fees";
import { pauseDate } from "@/lib/fees/pause";
import { HolidayFeesProvider, NoFeeChildButton } from "@/components/finances/holiday-fees";
import { formatNzDateTime } from "@/lib/nz-time";
import { getSettlingPlans } from "@/lib/data/settling";
import { SettlingPlanEditor } from "@/components/children/settling-plan";
import { notFound } from "next/navigation";
import { getChildById, getBillPayerOptions } from "@/lib/data/children";
import { getRosterRooms } from "@/lib/data/roster";
import { getAccidentIllnessRecordsForChild } from "@/lib/data/accident-illness";
import { getEmailHistoryForChild } from "@/lib/data/email";
import { getContactsForChild } from "@/lib/data/child-profile";
import { getChildRecord } from "@/lib/data/child-records";
import { getChildNsnView } from "@/lib/data/child-nsn";
import { ChildQuickCards } from "@/components/children/record/quick-cards";
import { ContactsSection } from "@/components/children/record/contacts-section";
import { AddSibling } from "@/components/children/add-sibling";
import { RestrictionsSection } from "@/components/children/record/restrictions-section";
import { HealthSection } from "@/components/children/record/health-section";
import { PermissionsSection } from "@/components/children/record/permissions-section";
import {
  updateChildDetails,
  updateChildWinzSubsidy,
  updateChildEnrolledSchedule,
  setChildScheduleTbc,
} from "@/lib/actions/children";
import { Panel } from "@/components/ui/panel";
import { StatusPill } from "@/components/ui/status-pill";
import { ChildAvatar } from "@/components/children/child-avatar";
import { ChildProfileShell, ProfileTabs, EditProfileButton } from "@/components/children/child-profile-shell";
import { ChildEditDrawer } from "@/components/children/child-edit-drawer";
import { ChildActionsMenu } from "@/components/children/child-actions-menu";
import { ChildOverview, ChildAlerts } from "@/components/children/child-overview";
import { ChildContactsEditor } from "@/components/children/child-contacts-manager";
import { ChildEnrolledScheduleForm } from "@/components/children/child-enrolled-schedule-form";
import { ChildHealthPanel } from "@/components/children/child-health-panel";
import { FeeAgreementEditor, FeeWaivers } from "@/components/children/fees/fee-agreement-editor";
import { getChildFeeView } from "@/lib/data/fee-agreements";
import { ChildWinzForm } from "@/components/children/child-winz-form";
import { ChildEmailsPanel } from "@/components/children/child-emails-panel";
import { ChevronRightIcon, EditIcon, MailIcon } from "@/components/icons";
import { childAgeInfo, enrolmentStatus } from "@/lib/child-format";
import { formatCurrency as money0, mondayOfDateString, nzTodayDateString } from "@/lib/utils";
import { CHILD_TAB_ALIASES, CHILD_TAB_TITLES, tabTitle } from "@/lib/page-titles";
import { canManagePhotos, getAlbumTitles, getChildPhotoFacets, getChildPhotoPermissions, listPhotos } from "@/lib/data/photos";
import { parseFilters } from "@/lib/photos/rules";
import { ChildPhotosTab } from "@/components/photos/child-photos-tab";
import { addDays, NEW_ENROLMENT_DAYS, WELCOME_STATUS_LABEL } from "@/lib/onboarding/welcome";
import { welcomeStatusFor } from "@/lib/data/onboarding";

import { WeeklyFeeSummary } from "@/components/children/fees/weekly-fee-summary";
import { getChildWeek, profileWeek } from "@/lib/data/child-week";
import { AbsenceProvider, RecordAbsenceButton } from "@/components/children/profile/absence-drawer";
import { ChangeDaysProvider, ChangeDaysButton } from "@/components/children/profile/regular-days";
import { DayStrip, Disclosure, WeekPicker } from "@/components/children/profile/week-tools";
import { AbsencesCard, BookedCard, Card, ReadinessCard, ChildFeeCard, ChildInvoiceHistory, FamilyAccountCard, FamilyCard, FeeBreakdownCard, FootLink, FundedHoursTable, Line, Note, UpcomingChanges, regularSummary } from "@/components/children/profile/profile-cards";
import { FamilyLink } from "@/components/children/profile/family-link";
import { removeChildWinzSubsidy } from "@/lib/actions/children";
import { childHref, returnLabel, safeReturn } from "@/lib/children/profile-links";
import { weekLabel } from "@/lib/children/week-format";
import { fmtHours } from "@/lib/fees/agreement";
import { PlusIcon, ArrowRightIcon } from "@/components/icons";

// The browser tab names the section shown, never the child.
export async function generateMetadata({ searchParams }: { searchParams: { tab?: string } }) {
  return { title: tabTitle(CHILD_TAB_TITLES, searchParams.tab, "overview") };
}

export const dynamic = "force-dynamic";

// p213: six sections. Older links (tab=contacts, permissions, invoices, notes, photos) still open the right one.
const TAB_KEYS = ["overview", "bookings", "fees", "whanau", "health", "more"];
const EDITS = ["days", "absence", "agreement", "ece", "winz", "waive", "family"];

export default async function ChildDetailPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { tab?: string; feeWeek?: string; edit?: string; day?: string; back?: string; room?: string; from?: string; to?: string; album?: string };
}) {
  const [child, rooms, billPayerOptions] = await Promise.all([
    getChildById(params.id),
    getRosterRooms(),
    getBillPayerOptions(),
  ]);
  if (!child) notFound();
  // Their welcome email, if one has been started (management logins; nothing for anyone else).
  const welcome = await welcomeStatusFor({ childId: child.id });
  // Settling-in plan (0146): management logins; nothing is read for anyone else.
  const settling = await getSettlingPlans([child.id]).catch(() => null);

  const today = nzTodayDateString();
  const thisWeek = mondayOfDateString(today);
  // One week for the whole profile. It stays in the address, so a link, a refresh or Back keeps it.
  const feeWeek = profileWeek(searchParams.feeWeek, thisWeek, mondayOfDateString);
  const edit = searchParams.edit && EDITS.includes(searchParams.edit) ? searchParams.edit : null;
  const back = safeReturn(searchParams.back);

  const [accidents, emails, contacts, recordRes, nsn, week, fee] = await Promise.all([
    getAccidentIllnessRecordsForChild(child.id),
    getEmailHistoryForChild(child.id),
    getContactsForChild(child.id, child.full_name),
    getChildRecord(child.id),
    getChildNsnView(child.id),
    // The week's bookings, time away and money, from the one fee calculation.
    getChildWeek(child as any, feeWeek, thisWeek).catch(() => null),
    // Agreement, 20 Hours ECE, waivers and their history, for the editors on Fees.
    getChildFeeView(child as any, feeWeek, thisWeek),
  ]);
  const record = recordRes.ok ? recordRes.record : null;
  // Photos (stage 2): only for logins that can see photos; nothing is read for anyone else.
  const photos = (await canManagePhotos()) ? await loadChildPhotos(child.id, searchParams, rooms) : null;
  const recordHref = `/children/${child.id}/record`;
  const recordProblem = recordRes.ok ? null : (
    <p role="alert" className="rounded-2xl bg-status-attentionBg px-4 py-3 text-sm text-charcoal" data-record-unavailable>
      <span className="font-semibold">Unable to check allergies, collection and permissions.</span> {recordRes.error} Until this loads, treat nothing as confirmed: check the paper record.
    </p>
  );

  // 0160: pausing fees and no-fee weeks (the same reviewed step as Weekly fees).
  const holiday = await getHolidayState();
  // Weeks with no charge for this child (a pause or a waiver): they have no invoice, so they're listed with the history.
  const childNoFeeWeeks = (child as any).bill_payer_id && week?.canSeeMoney
    ? (await getFamilyNoFeeWeeks((child as any).bill_payer_id, addDays(thisWeek, -26 * 7), addDays(thisWeek, 7)).catch(() => [])).filter((w) => w.lines.some((l) => l.childId === child.id)).reverse()
    : [];
  const feeSummary = {
    weekStart: fee.weekStart,
    thisWeek: fee.thisWeek,
    effectiveFrom: fee.effectiveFrom,
    usual: fee.usual,
    week: fee.week,
    winzWeekly: fee.ctx.winzWeekly,
    turnsThreeOn: fee.ctx.turnsThreeOn,
    eceReference: fee.agreement?.ece_reference ?? null,
    discountReason: fee.agreement?.discount_kind
      ? `${fee.agreement.discount_kind === "percent" ? `${fee.agreement.discount_value}%` : `$${Number(fee.agreement.discount_value).toFixed(2)}`} off each week — ${fee.agreement.discount_reason}`
      : null,
    invoiceLine: fee.invoiceLine,
    childId: child.id,
    canEdit: fee.canEdit,
  };
  const firstName = (record?.child.preferred_name || child.full_name).trim().split(/\s+/)[0];
  const age = childAgeInfo(child, today);
  const enrolment = enrolmentStatus(child, today);
  const emailHref = `/email?childId=${child.id}`;
  const active = child.status === "active";
  const money = week?.money ?? null;
  const isAdmin = Boolean(week?.isAdmin);
  const here = (tab: "overview" | "bookings" | "fees" | "whanau" | "health" | "more", extra: { edit?: any; anchor?: string } = {}) => childHref(child.id, { tab, week: feeWeek, back, ...extra });
  const pastWeek = feeWeek < thisWeek;
  const shortWeek = weekLabel(feeWeek).replace(/ \d{4}$/, "");

  // Three separate questions: is the care record complete, are bookings set, can this child be billed.
  const readyCare = record ? record.toConfirm.map((i) => ({ text: i.text, href: `${recordHref}#${i.section}` })) : null;
  const readyBookings: Array<{ text: string; href: string }> = [];
  if (week && active) {
    if (week.member.booking?.tbc) readyBookings.push({ text: "Booked days are marked to be confirmed", href: here("bookings", { edit: "days", anchor: "bookings" }) });
    else if (!week.days.some((d) => d.start && d.end)) readyBookings.push({ text: "No booked days yet", href: here("bookings", { edit: "days", anchor: "bookings" }) });
    if (!child.start_date) readyBookings.push({ text: "No start date recorded, so they count as already started", href: recordHref });
    if (week.away.some((a) => !a.charge)) readyBookings.push({ text: "Time away with no fee decision yet", href: here("bookings", { anchor: "time-away" }) });
  }
  const readyBilling: Array<{ text: string; href: string }> | null = money && week && active ? [] : null;
  if (readyBilling && money && week) {
    if (!money.family) readyBilling.push({ text: "No family account linked", href: here("whanau", { edit: "family", anchor: "contacts-bill-payer" }) });
    if (week.calc.needsConfirmation || week.calc.eceSource === "suggested") readyBilling.push({ text: "20 Hours ECE not confirmed against a signed form", href: here("fees", { edit: "ece", anchor: "fee-settings" }) });
    else if (money.child.share === null && !week.unverified && week.days.some((d) => d.start && d.end)) readyBilling.push({ text: "Fee agreement needs checking", href: here("fees", { edit: "agreement", anchor: "fee-settings" }) });
    if (money.invoice?.held) readyBilling.push({ text: "This week's draft invoice is on hold", href: `/finances/fees?week=${feeWeek}` });
  }

  const period = (primary: React.ReactNode) => (
    <div className="flex flex-wrap items-center justify-between gap-3" data-period>
      <WeekPicker childId={child.id} weekStart={feeWeek} thisWeek={thisWeek} back={back} />
      {primary}
    </div>
  );
  const recordAbsence = (
    <RecordAbsenceButton className="btn-primary min-h-[44px]">
      <PlusIcon className="h-4 w-4" />
      Record absence
    </RecordAbsenceButton>
  );
  const weekUnavailable = (
    <p role="alert" className="rounded-2xl bg-status-attentionBg px-4 py-3 text-sm text-charcoal" data-week-unavailable>
      This week&apos;s bookings and fees couldn&apos;t be loaded just now. Refresh to try again. Nothing has been changed.
    </p>
  );

  const tabs = [
    {
      key: "overview",
      label: "Overview",
      content: (
        <div className="flex flex-col gap-4">
          {period(recordAbsence)}
          {record ? <ChildQuickCards record={record} recordHref={recordHref} /> : <>{recordProblem}<ChildAlerts child={child} contacts={contacts} /></>}
          {!welcome && active && child.start_date && child.start_date >= addDays(today, -NEW_ENROLMENT_DAYS) && (
            <Note testid="new-starter">
              <span className="font-semibold">New starter.</span> No welcome email has been prepared for {firstName}&apos;s whānau yet.{" "}
              <Link href={`/children/welcome?child=${child.id}`} className="font-medium text-lilac-700 underline underline-offset-4" data-child-welcome>Prepare welcome email</Link>
            </Note>
          )}
          {week ? (
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(320px,1fr)]">
              <div className="flex min-w-0 flex-col gap-4">
                <BookedCard w={week} canEditDays={active} />
                <UpcomingChanges w={week} canEditDays={active} />
                <ReadinessCard care={readyCare} bookings={readyBookings} billing={readyBilling} />
              </div>
              {money && (
                <div className="flex min-w-0 flex-col gap-4">
                  <ChildFeeCard w={week} childId={child.id} back={back} />
                  <FamilyCard w={week} />
                </div>
              )}
            </div>
          ) : (
            weekUnavailable
          )}
        </div>
      ),
    },
    {
      key: "bookings",
      label: "Bookings",
      content: (
        <div className="flex flex-col gap-4">
          {period(recordAbsence)}
          {week ? (
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(320px,1fr)]">
              <div className="flex min-w-0 flex-col gap-4">
                <Card id="bookings" title="Regular bookings" action={active ? <ChangeDaysButton className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">Change days</ChangeDaysButton> : undefined}>
                  <p className="text-sm text-charcoal/70" data-regular-summary>{regularSummary(week)}</p>
                  <div className="mt-3"><DayStrip days={week.days} stacked /></div>
                  <div className="mt-3">
                    <Note testid="bookings-note">
                      {week.upcoming.length > 0
                        ? "A change to the regular days is scheduled. The week on show keeps the days booked for it."
                        : `A one-off day away leaves ${firstName}'s regular days in place. Choose a day to record it.`}
                    </Note>
                  </div>
                  <Disclosure className="mt-3 border-t border-charcoal/10 pt-1" defaultOpen={edit === "days" && pastWeek} correctBooking summary="Correct the booking for an earlier week, or mark the days to be confirmed">
                    <ChildEnrolledScheduleForm
                      schedule={child.enrolled_schedule}
                      onSave={updateChildEnrolledSchedule.bind(null, child.id)}
                      onToggleTbc={setChildScheduleTbc.bind(null, child.id)}
                      fee={{ agreement: fee.agreement, ctx: fee.ctx, thisWeek }}
                    />
                  </Disclosure>
                </Card>
                <UpcomingChanges w={week} canEditDays={active} />
                <AbsencesCard w={week} canRecord={active} />
                <Card id="settling-plan" title="Settling visits">
                  {settling && settling.state !== "hidden" ? (
                    settling.state === "needs_update" ? (
                      <p className="text-sm text-charcoal" data-settling-needs-update>Settling-in plans need the latest database update (0146).</p>
                    ) : (
                      <>
                        <p className="mb-3 text-sm text-charcoal/70">Visits before and around the start. They are kept apart from booked sessions, attendance, 20 Hours ECE and fees.</p>
                        <SettlingPlanEditor plan={settling.plans[child.id]} context={settling.context[child.id]} childName={firstName} />
                      </>
                    )
                  ) : (
                    <p className="text-sm text-charcoal/70" data-no-visits>No settling visits. They are kept apart from bookings and fees.</p>
                  )}
                </Card>
              </div>
              <div className="flex min-w-0 flex-col gap-4">
                {money && <ChildFeeCard w={week} childId={child.id} back={back} />}
                <Card id="funded-hours" title="Funded hours" footer={money ? <FootLink href={here("fees", { edit: "ece", anchor: "fee-settings" })}>Check the allocation</FootLink> : undefined}>
                  <FundedHoursTable w={week} />
                </Card>
              </div>
            </div>
          ) : (
            weekUnavailable
          )}
        </div>
      ),
    },
    ...(money && week
      ? [
          {
            key: "fees",
            label: "Fees",
            content: (
              <HolidayFeesProvider state={holiday} week={feeWeek}>
                <div className="flex flex-col gap-4">
                  {period(
                    money.family ? (
                      <Link href={`/finances/clients/${money.family.id}`} className="btn-primary min-h-[44px]" data-family-account>
                        Family account
                        <ArrowRightIcon className="h-4 w-4" />
                      </Link>
                    ) : null
                  )}
                  {!fee.agreementsReady && (
                    <p role="alert" className="rounded-xl bg-status-attentionBg px-3 py-2 text-sm text-charcoal">
                      Fee agreements need the 0089 database update. Until then, fees use what&apos;s on the child&apos;s record and 20 Hours ECE is treated as not yet verified.
                    </p>
                  )}
                  <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(320px,1fr)]">
                    <div className="flex min-w-0 flex-col gap-4">
                      <FeeBreakdownCard
                        w={week}
                        childId={child.id}
                        back={back}
                        action={
                          money.child.noCharge
                            ? undefined
                            : <NoFeeChildButton childId={child.id} week={feeWeek} className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" label="Waive week" />
                        }
                      />
                      <ChildInvoiceHistory w={week} childId={child.id} />
                      {childNoFeeWeeks.length > 0 && (
                        <Card id="no-fee-weeks" title="Weeks with no charge">
                          <ul className="divide-y divide-charcoal/10 text-sm text-charcoal" data-child-no-fee-weeks>
                            {childNoFeeWeeks.map((w) => {
                              const line = w.lines.find((l) => l.childId === child.id)!;
                              return (
                                <li key={w.week} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-3" data-child-no-fee-week={w.week}>
                                  <span>
                                    <span className="font-medium">Week of {pauseDate(w.week)}</span> · {(line.reason ?? "").trim() || "Fee waived"} · No charge
                                  </span>
                                  <span className="flex items-baseline gap-4">
                                    <span className="tabular-nums">{money0(0)}</span>
                                    <Link href={`/finances/clients/${(child as any).bill_payer_id}/no-fee-week?week=${w.week}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                                      View summary
                                    </Link>
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        </Card>
                      )}
                      <Card id="fee-settings" title="Agreement and changes">
                        <p className="text-sm text-charcoal/70" data-week-vs-start>
                          You&apos;re reviewing the week of <span className="font-medium text-charcoal">{weekLabel(feeWeek)}</span>. A change to the agreement or 20 Hours ECE has its own start date, shown in the editor. If that date is earlier than a draft invoice, the draft is listed in Weekly fees to review.
                        </p>
                        <Disclosure className="mt-2 border-t border-charcoal/10 pt-1" defaultOpen={edit === "agreement" || edit === "ece" || week.calc.needsConfirmation} section="agreement" summary="Fee agreement and 20 Hours ECE">
                          {/* The week in full, with the 20 Hours ECE check: suggested hours stay marked as not confirmed until they're checked against a signed form. */}
                          <div className="pb-4">
                            <WeeklyFeeSummary data={feeSummary} idPrefix="settings-fee" weekHref={(w) => childHref(child.id, { tab: "fees", week: w, back })} />
                          </div>
                          <FeeAgreementEditor childId={child.id} current={fee.agreement} bookings={fee.bookings} ctx={fee.ctx} thisWeek={thisWeek} canEdit={fee.canEdit} history={fee.agreements} />
                        </Disclosure>
                        <Disclosure className="border-t border-charcoal/10 pt-1" defaultOpen={edit === "waive"} section="waivers" summary={`Waivers${fee.waivers.filter((x) => !x.revoked).length ? ` (${fee.waivers.filter((x) => !x.revoked).length})` : ""}`}>
                          <div className="flex flex-col gap-3 pb-2">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-child-no-fee>
                              <NoFeeChildButton childId={child.id} week={feeWeek} className="btn-secondary min-h-[44px] px-3" label={`Waive ${firstName}'s whole week…`} />
                              {holiday.canManage && <p className="text-sm text-charcoal/70">Shows the family&apos;s revised fee and what whānau will see before anything is saved.</p>}
                            </div>
                            <FeeWaivers
                              childId={child.id}
                              canEdit={fee.canEdit}
                              thisWeek={feeWeek}
                              waivers={fee.waivers}
                              partOnly
                              preview={{ firstName, feeBefore: money.child.feeBeforeWinz, winzOnFile: money.child.winzOnFile, siblingsTotal: money.siblings.some((x) => x.share === null) ? null : money.siblings.reduce((n, x) => n + (x.share ?? 0), 0), shareNow: money.child.share }}
                            />
                          </div>
                        </Disclosure>
                        <Disclosure className="border-t border-charcoal/10 pt-1" defaultOpen={edit === "winz"} id="winz" section="winz" summary={`WINZ Childcare Subsidy${child.winz_subsidy?.weekly_payment ? ` · ${money0(Number(child.winz_subsidy.weekly_payment))} a week on file` : ""}`}>
                          <div className="pb-2">
                            <ChildWinzForm
                              subsidy={child.winz_subsidy}
                              appliedThisWeek={money.child.share === null ? null : money.child.winzApplied}
                              weekText={shortWeek}
                              onSave={updateChildWinzSubsidy.bind(null, child.id)}
                              onRemove={removeChildWinzSubsidy.bind(null, child.id)}
                              startOpen={edit === "winz" && !child.winz_subsidy?.weekly_payment}
                            />
                          </div>
                        </Disclosure>
                      </Card>
                    </div>
                    <div className="flex min-w-0 flex-col gap-4">
                      <FamilyAccountCard w={week} />
                      <Card id="usual-agreement" title="Usual agreement" footer={<FootLink href={here("fees", { edit: "agreement", anchor: "fee-settings" })}>View agreement</FootLink>}>
                        <dl>
                          <Line
                            label={week.calc.feeType === "fixed" ? "Fixed weekly fee" : "Hourly fee"}
                            hint={fee.agreement?.discount_kind ? `${fee.agreement.discount_kind === "percent" ? `${fee.agreement.discount_value}%` : money0(Number(fee.agreement.discount_value))} off each week · ${fee.agreement.discount_reason}` : "No discount"}
                            value={week.calc.feeType === "fixed" ? money0(week.usual.baseFee) : `${money0(week.calc.hourlyRate)} an hour`}
                            testid="usual-rate"
                          />
                          <Line
                            label="20 Hours ECE"
                            hint={week.calc.eceSource === "confirmed" ? "Confirmed against a signed form" : week.calc.eceSource === "suggested" ? "Suggested from bookings. Not confirmed yet" : week.calc.eceSource === "not_using" ? "Not using it here" : week.calc.eceSource === "none" ? "Under 3" : "Age not recorded"}
                            value={week.usual.fundedHours > 0 ? fmtHours(week.usual.fundedHours) : "—"}
                            testid="usual-ece"
                          />
                          <Line label="WINZ subsidy" hint={child.winz_subsidy?.renewal_date ? `Renewal ${child.winz_subsidy.renewal_date.split("-").reverse().join("/")}` : undefined} value={money.child.winzOnFile !== null ? `${money0(money.child.winzOnFile)} a week` : "None"} testid="usual-winz" />
                          <Line label="Usual family share" value={money.usualShare === null ? "—" : money0(money.usualShare)} strong testid="usual-share" />
                        </dl>
                      </Card>
                    </div>
                  </div>
                </div>
              </HolidayFeesProvider>
            ),
          },
        ]
      : []),
    {
      key: "whanau",
      label: "Whānau",
      count: record ? record.contacts.length : contacts.ok ? contacts.child.contacts.length : undefined,
      content: (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          {record ? (
            <div className="flex min-w-0 flex-col gap-4">
              <ContactsSection childId={child.id} childName={record.child.preferred_name || child.full_name} contacts={record.contacts} pickup={record.pickup} linkable={record.linkable} billPayer={null} />
              <RestrictionsSection childId={child.id} restrictions={record.restrictions} privateParts={record.restrictionPrivate} contacts={record.contacts} pickup={record.pickup} isAdmin={record.isAdmin} today={record.today} />
            </div>
          ) : (
            <div className="flex min-w-0 flex-col gap-4">
              {recordProblem}
              <Panel
                id="contacts-list"
                title="Contacts"
                description="Who can pick up, who to call in an emergency, and anyone who must not have access."
                bodyClassName="border-t border-charcoal/10 px-5 py-4"
              >
                {contacts.ok ? <ChildContactsEditor child={contacts.child} /> : <p className="text-sm text-charcoal">{contacts.error}</p>}
              </Panel>
            </div>
          )}
          <div className="flex min-w-0 flex-col gap-4">
            <Card id="contacts-bill-payer" title="Family account">
              <FamilyLink
                childId={child.id}
                firstName={firstName}
                current={child.bill_payer ? { id: child.bill_payer.id, name: child.bill_payer.full_name, email: child.bill_payer.email ?? null, phone: child.bill_payer.phone ?? null } : null}
                unlistedNote={child.bill_payer_unlisted_note ?? null}
                siblings={child.siblings}
                canSeeMoney={Boolean(money)}
                contacts={(record?.contacts ?? [])
                  .filter((c) => !c.forbidden_access)
                  .sort((a, b) => Number(b.is_parent_guardian) - Number(a.is_parent_guardian))
                  .map((c) => ({ id: c.id, name: c.full_name, relationship: c.relationship, email: c.email ?? null, phone: c.phone ?? null }))}
                startOpen={edit === "family"}
              />
              <p className="mt-3 text-[13px] text-charcoal/70">The family account is who pays. It doesn&apos;t give anyone permission to collect {firstName}: that is set on each contact.</p>
            </Card>
            <Card id="contacts-family" title="Whānau details">
              <p className="text-sm text-charcoal/70">First contact email</p>
              <p className="break-all text-sm text-charcoal">{child.primary_contact_email ?? <span className="text-charcoal/70">Not recorded</span>}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href={emailHref} className="btn-secondary min-h-[44px]">
                  <MailIcon className="h-4 w-4" />
                  Email whānau
                </Link>
              </div>
              <p className="mt-4 text-sm text-charcoal/70">Siblings enrolled</p>
              {child.siblings.length === 0 ? (
                <p className="text-sm text-charcoal" data-no-siblings>None yet. Siblings share a family account.</p>
              ) : (
                <ul className="mt-1 flex flex-wrap gap-2">
                  {child.siblings.map((s) => (
                    <li key={s.id}>
                      <Link href={`/children/${s.id}`} className="inline-flex min-h-[40px] items-center rounded-full bg-lilac-100 px-3 text-sm font-medium text-charcoal hover:bg-lilac-200">{s.full_name}</Link>
                    </li>
                  ))}
                </ul>
              )}
              <AddSibling childId={child.id} childName={record?.child.preferred_name || child.full_name} />
            </Card>
          </div>
        </div>
      ),
    },
    {
      key: "health",
      label: "Health & permissions",
      count: accidents.length,
      content: (
        <div className="flex flex-col gap-4">
          {record ? <HealthSection childId={child.id} status={record.child.allergy_status} allergies={record.allergies} dietary={record.child.dietary_preferences} /> : recordProblem}
          <ChildHealthPanel records={accidents} childId={child.id} usesOwnSunblock={child.uses_own_sunblock} sunblockInstructions={child.sunblock_instructions} />
          <div id="permissions" className="scroll-mt-4">
            {record ? <PermissionsSection childId={child.id} permissions={record.permissions} contacts={record.contacts} isAdmin={record.isAdmin} today={record.today} wordingHref="/settings/permission-wording" /> : null}
          </div>
        </div>
      ),
    },
    {
      key: "more",
      label: "More",
      content: (
        <div className="flex flex-col gap-4">
          <Card id="more-tools" title={`More for ${firstName}`}>
            <ul className="divide-y divide-charcoal/10" data-more-tools>
              <li>
                <Link href={recordHref} className="flex min-h-[56px] items-center justify-between gap-3 py-2 text-sm text-charcoal" data-enrolment-record-more>
                  <span><span className="font-semibold">Enrolment record</span><span className="block text-charcoal/70">{record && record.toConfirm.length ? `${record.toConfirm.length} still to confirm` : "Every detail in one place, to check or print"}</span></span>
                  <ArrowRightIcon className="h-4 w-4 shrink-0" />
                </Link>
              </li>
              <li className="flex min-h-[56px] flex-wrap items-center justify-between gap-3 py-2 text-sm text-charcoal">
                <span><span className="font-semibold">Details</span><span className="block text-charcoal/70">Name, birth date, room, start and leaving dates</span></span>
                <EditProfileButton variant="link">Edit profile</EditProfileButton>
              </li>
              <li>
                {welcome ? (
                  <Link href={`/children/welcome?email=${welcome.id}`} className="flex min-h-[56px] items-center justify-between gap-3 py-2 text-sm text-charcoal" data-child-welcome-status={welcome.status}>
                    <span><span className="font-semibold">Welcome email</span><span className="block text-charcoal/70">{welcome.held ? "Held, needs review" : welcome.scheduledFor ? `Scheduled ${formatNzDateTime(welcome.scheduledFor)}` : WELCOME_STATUS_LABEL[welcome.status] ?? welcome.status}</span></span>
                    <ArrowRightIcon className="h-4 w-4 shrink-0" />
                  </Link>
                ) : active && child.start_date && child.start_date >= addDays(today, -NEW_ENROLMENT_DAYS) ? (
                  <Link href={`/children/welcome?child=${child.id}`} className="flex min-h-[56px] items-center justify-between gap-3 py-2 text-sm text-charcoal" data-child-welcome>
                    <span><span className="font-semibold">Welcome email</span><span className="block text-charcoal/70">Prepare one for {firstName}&apos;s whānau</span></span>
                    <ArrowRightIcon className="h-4 w-4 shrink-0" />
                  </Link>
                ) : (
                  <p className="flex min-h-[56px] flex-col justify-center py-2 text-sm text-charcoal"><span className="font-semibold">Welcome email</span><span className="text-charcoal/70">None started</span></p>
                )}
              </li>
              <li>
                <Link href={emailHref} className="flex min-h-[56px] items-center justify-between gap-3 py-2 text-sm text-charcoal">
                  <span><span className="font-semibold">Email whānau</span><span className="block text-charcoal/70">{emails.length ? `${emails.length} email${emails.length === 1 ? "" : "s"} sent so far` : "No emails sent yet"}</span></span>
                  <ArrowRightIcon className="h-4 w-4 shrink-0" />
                </Link>
              </li>
              <li className="flex min-h-[56px] flex-wrap items-center justify-between gap-3 py-2 text-sm text-charcoal">
                <span><span className="font-semibold">{active ? "Leaving" : "Returning"}</span><span className="block text-charcoal/70">{active ? (child.leaving_date ? `Leaving date ${child.leaving_date.split("-").reverse().join("/")}` : "Mark as left, or set a leaving date in Details") : "Mark as enrolled again"}</span></span>
                <ChildActionsMenu childId={child.id} fullName={child.full_name} status={child.status} />
              </li>
            </ul>
          </Card>
          <ChildOverview
            child={child}
            age={age}
            enrolment={enrolment}
            contacts={contacts}
            accidents={accidents}
            emails={emails}
            restrictedContactIds={record ? record.pickup.filter((p) => p.restriction).map((p) => p.contact.id) : []}
            nsn={nsn}
          />
          <div id="notes" className="scroll-mt-4">
            <ChildEmailsPanel childId={child.id} notes={child.notes} history={emails} />
          </div>
          {photos && (
            <div id="photos" className="scroll-mt-4">
              <ChildPhotosTab
                childId={child.id}
                firstName={child.full_name.split(" ")[0]}
                left={child.status !== "active"}
                total={photos.total}
                childMode={photos.childMode}
                search={photos.search}
                uses={photos.uses}
              />
            </div>
          )}
        </div>
      ),
    },
  ];
  const tabKeys = tabs.map((t) => t.key);
  const versions = (week?.bookings ?? []).map((b) => ({ id: b.id, effective_from: b.effective_from, created_at: b.created_at, times: b.times }));

  return (
    <ChildProfileShell initialTab={searchParams.tab ?? "overview"} tabKeys={tabKeys} tabTitles={CHILD_TAB_TITLES} aliases={CHILD_TAB_ALIASES}>
      <AbsenceProvider childId={child.id} firstName={firstName} weekStart={feeWeek} days={week?.days ?? []} isAdmin={isAdmin} canRecord={active && Boolean(week)} initialDate={edit === "absence" ? searchParams.day ?? "" : null}>
        <ChangeDaysProvider childId={child.id} firstName={firstName} thisWeek={thisWeek} versions={versions} initialFrom={edit === "days" && !pastWeek && active ? feeWeek : null}>
          <div className="child-profile mx-auto flex w-full max-w-[1160px] flex-col gap-4">
            <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-charcoal/70">
              {back ? (
                <Link href={back} className="rounded font-medium text-lilac-700 hover:underline" data-back-link>← {returnLabel(back)}</Link>
              ) : (
                <>
                  <Link href="/children" className="rounded hover:text-charcoal hover:underline">Children</Link>
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                  {child.room_name && (
                    <>
                      <span>{child.room_name}</span>
                      <ChevronRightIcon className="h-3.5 w-3.5" />
                    </>
                  )}
                  <span aria-current="page" className="font-medium text-charcoal">{child.full_name}</span>
                </>
              )}
            </nav>

            <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
              <div className="flex min-w-0 items-center gap-3.5">
                <ChildAvatar fullName={child.full_name} roomColor={child.room_color} photoUrl={child.photo_url} size="xl" decorative />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <h1 className="break-words text-[26px] font-bold leading-tight tracking-tight text-charcoal md:text-[32px]">{child.full_name}</h1>
                    <StatusPill tone={enrolment.tone}>{enrolment.label}</StatusPill>
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-charcoal/70">
                    <span title={age.detail ?? undefined}>
                      {age.text}
                      {age.estimated && <span className="sr-only"> (estimated)</span>}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{child.room_name ?? "No room"}</span>
                    {child.start_date && child.start_date > today && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span data-starts>Starts {child.start_date.split("-").reverse().join("/")}</span>
                      </>
                    )}
                    {child.leaving_date && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span data-leaves>{child.leaving_date < today ? "Left" : "Leaving"} {child.leaving_date.split("-").reverse().join("/")}</span>
                      </>
                    )}
                  </p>
                  {age.estimated && <p className="mt-0.5 text-xs text-charcoal/70">Date of birth not recorded. Age estimated.</p>}
                </div>
              </div>
              <div className="flex items-center gap-4">
              <span className="hidden sm:block"><EditProfileButton variant="link">Edit profile</EditProfileButton></span>
              <Link href={recordHref} className="btn-secondary min-h-[44px]" data-enrolment-record>
                Enrolment record
                {record && record.toConfirm.length > 0 && (
                  <span className="rounded-full bg-status-attention px-1.5 text-[11px] font-semibold text-white" title="Still to confirm">{record.toConfirm.length}</span>
                )}
              </Link>
              </div>
            </header>

            <ProfileTabs tabs={tabs} mobileKeys={money ? ["overview", "bookings", "fees"] : ["overview", "bookings", "whanau"]} moreLabel="More" />
          </div>
        </ChangeDaysProvider>
      </AbsenceProvider>

      <ChildEditDrawer
        childId={child.id}
        childName={child.full_name}
        roomColor={child.room_color}
        photoUrl={child.photo_url}
        rooms={rooms}
        billPayerOptions={billPayerOptions}
        contactOptions={[]}
        onSave={updateChildDetails.bind(null, child.id)}
        nsn={nsn.access === "full" ? { value: nsn.nsn } : null}
        feeCheck={{ turnsThreeOn: fee.ctx.turnsThreeOn, canSeeMoney: Boolean(money) }}
        values={{
          fullName: child.full_name,
          gender: child.gender,
          ageYears: child.age_years,
          ageMonths: child.age_months,
          dateOfBirth: child.date_of_birth,
          residentialAddress: child.residential_address,
          primaryContactEmail: child.primary_contact_email,
          roomId: child.room_id,
          roomNotes: child.room_notes,
          billPayerName: child.bill_payer_name,
          billPayerUnlistedNote: child.bill_payer_unlisted_note,
          notes: child.notes,
          startDate: child.start_date,
          leavingDate: child.leaving_date,
        }}
      />
    </ChildProfileShell>
  );
}

/** The child's photos: count, latest, permissions and filter lists. The
 * gallery itself loads when the Photos tab is opened. */
async function loadChildPhotos(childId: string, sp: Record<string, string | undefined>, rooms: Array<{ id: string; name: string }>) {
  try {
    const [facets, recent, uses] = await Promise.all([
      getChildPhotoFacets(childId),
      listPhotos({ view: "all", child: childId, room: null, from: null, to: null, uploader: null, album: null }, null, 6),
      getChildPhotoPermissions([childId]),
    ]);
    if (!facets) return null;
    const albums = await getAlbumTitles(facets.albums.map((a) => a.albumId));
    const f = parseFilters(sp);
    return {
      total: facets.total,
      recent: recent.items,
      uses: uses[0]?.uses ?? null,
      search: { room: f.room, from: f.from, to: f.to, album: f.album },
      childMode: {
        ready: facets.ready,
        months: facets.months,
        rooms: facets.ready
          ? facets.rooms.map((r) => ({ id: r.roomId, name: rooms.find((x) => x.id === r.roomId)?.name ?? "A room", count: r.count }))
          : rooms.map((r) => ({ id: r.id, name: r.name, count: 0 })),
        albums: albums.map((a) => ({ id: a.id, title: a.title, count: facets.albums.find((x) => x.albumId === a.id)?.count ?? 0 })),
      },
    };
  } catch {
    return null;
  }
}
