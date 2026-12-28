import Link from "next/link";
import { getHolidayState, getFamilyNoFeeWeeks } from "@/lib/data/holiday-fees";
import { HolidayFeesProvider, NoFeeChildButton } from "@/components/finances/holiday-fees";
import { pauseDate } from "@/lib/fees/pause";
import { formatNzDateTime } from "@/lib/nz-time";
import { getSettlingPlans } from "@/lib/data/settling";
import { SettlingPlanEditor } from "@/components/children/settling-plan";
import { notFound } from "next/navigation";
import { getChildById, getBillPayerOptions } from "@/lib/data/children";
import { getRosterRooms } from "@/lib/data/roster";
import { getAccidentIllnessRecordsForChild } from "@/lib/data/accident-illness";
import { getInvoicesForChild } from "@/lib/data/invoices";
import { getEmailHistoryForChild } from "@/lib/data/email";
import { getContactsForChild } from "@/lib/data/child-profile";
import { getChildRecord } from "@/lib/data/child-records";
import { getChildNsnView } from "@/lib/data/child-nsn";
import { ChildQuickCards, ToConfirmPanel } from "@/components/children/record/quick-cards";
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
import { WeeklyFeeSummary } from "@/components/children/fees/weekly-fee-summary";
import { FeeAgreementEditor, FeeWaivers } from "@/components/children/fees/fee-agreement-editor";
import { getChildFeeView } from "@/lib/data/fee-agreements";
import { ChildWinzForm } from "@/components/children/child-winz-form";
import { ChildInvoicesPanel } from "@/components/children/child-invoices-panel";
import { ChildEmailsPanel } from "@/components/children/child-emails-panel";
import { ChevronRightIcon, EditIcon, MailIcon } from "@/components/icons";
import { childAgeInfo, enrolmentStatus } from "@/lib/child-format";
import { formatCurrency as money0, mondayOfDateString, nzTodayDateString } from "@/lib/utils";
import { CHILD_TAB_TITLES, tabTitle } from "@/lib/page-titles";
import { TimeAwayPanel } from "@/components/children/time-away-panel";
import { getChildTimeAway } from "@/lib/data/time-away";
import { canManagePhotos, getAlbumTitles, getChildPhotoFacets, getChildPhotoPermissions, listPhotos } from "@/lib/data/photos";
import { parseFilters } from "@/lib/photos/rules";
import { ChildPhotosTab, RecentPhotosCard } from "@/components/photos/child-photos-tab";
import { TabLink } from "@/components/children/child-profile-shell";
import { addDays, NEW_ENROLMENT_DAYS, WELCOME_STATUS_LABEL } from "@/lib/onboarding/welcome";
import { welcomeStatusFor } from "@/lib/data/onboarding";

// The browser tab names the section shown, never the child.
export async function generateMetadata({ searchParams }: { searchParams: { tab?: string } }) {
  return { title: tabTitle(CHILD_TAB_TITLES, searchParams.tab, "overview") };
}

export const dynamic = "force-dynamic";

const TAB_KEYS = ["overview", "contacts", "bookings", "health", "permissions", "invoices", "notes"];

export default async function ChildDetailPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { tab?: string; feeWeek?: string; room?: string; from?: string; to?: string; album?: string };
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

  const [accidents, invoices, emails, contacts, recordRes, nsn, timeAway] = await Promise.all([
    getAccidentIllnessRecordsForChild(child.id),
    getInvoicesForChild(child.id),
    getEmailHistoryForChild(child.id),
    getContactsForChild(child.id, child.full_name),
    getChildRecord(child.id),
    getChildNsnView(child.id),
    getChildTimeAway(child.id).catch(() => ({ ready: false, items: [] })),
  ]);
  const record = recordRes.ok ? recordRes.record : null;
  // Photos (stage 2): only for logins that can see photos; nothing is read for anyone else.
  const photos = (await canManagePhotos()) ? await loadChildPhotos(child.id, searchParams, rooms) : null;
  const recordHref = `/children/${child.id}/record`;
  const recordProblem = recordRes.ok ? null : (
    <p className="rounded-2xl bg-status-attentionBg px-4 py-3 text-sm text-charcoal">{recordRes.error}</p>
  );

  const today = nzTodayDateString();
  const thisWeek = mondayOfDateString(today);
  const feeWeek = searchParams.feeWeek && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.feeWeek) ? mondayOfDateString(searchParams.feeWeek) : thisWeek;
  // One fee calculation for both Bookings and Fee settings (and the same
  // one Finance → Fees and invoices use).
  const fee = await getChildFeeView(child as any, feeWeek, thisWeek);
  // 0160: pausing fees and no-fee weeks (the same dialog as Finance → Fees), and this child's no-fee weeks.
  const holiday = await getHolidayState();
  const childNoFeeWeeks = (child as any).bill_payer_id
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
  const age = childAgeInfo(child, today);
  const enrolment = enrolmentStatus(child, today);
  const emailHref = `/email?childId=${child.id}`;

  const tabs = [
    {
      key: "overview",
      label: "Overview",
      content: (
        <div className="flex flex-col gap-5">
          {record ? (
            <>
              <ChildQuickCards record={record} recordHref={recordHref} />
              <ToConfirmPanel items={record.toConfirm} recordHref={recordHref} compact />
            </>
          ) : (
            <>
              {recordProblem}
              <ChildAlerts child={child} contacts={contacts} />
            </>
          )}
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
          {photos && (
            <RecentPhotosCard
              total={photos.total}
              items={photos.recent}
              viewAll={
                <TabLink tab="photos">View all</TabLink>
              }
            />
          )}
        </div>
      ),
    },
    {
      key: "contacts",
      label: "Contacts",
      count: record ? record.contacts.length : contacts.ok ? contacts.child.contacts.length : undefined,
      content: (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          {record ? (
            <div className="flex flex-col gap-5">
              <ContactsSection childId={child.id} childName={record.child.preferred_name || child.full_name} contacts={record.contacts} pickup={record.pickup} linkable={record.linkable} billPayer={record.child.bill_payer} />
              <RestrictionsSection childId={child.id} restrictions={record.restrictions} privateParts={record.restrictionPrivate} contacts={record.contacts} pickup={record.pickup} isAdmin={record.isAdmin} today={record.today} />
            </div>
          ) : (
            <Panel
              id="contacts-list"
              title="Contacts"
              description="Who can pick up, who to call in an emergency, and anyone who must not have access. Shared with the Contact numbers page and the staff-room tablet."
              bodyClassName="border-t border-charcoal/10 px-5 py-4"
            >
              {contacts.ok ? <ChildContactsEditor child={contacts.child} /> : <p className="text-sm text-charcoal">{contacts.error}</p>}
            </Panel>
          )}
          <div className="flex flex-col gap-5">
            <Panel
              id="contacts-bill-payer"
              title="Bill payer"
              headerAction={<EditProfileButton variant="link">Edit</EditProfileButton>}
              bodyClassName="border-t border-charcoal/10 px-5 py-4 text-sm"
            >
              {child.bill_payer ? (
                <div className="flex flex-col gap-1 text-charcoal">
                  <p className="font-medium">{child.bill_payer.full_name}</p>
                  <p>{child.bill_payer.phone ?? <span className="text-charcoal/70">No phone recorded</span>}</p>
                  <p className="break-all">{child.bill_payer.email ?? <span className="text-charcoal/70">No email recorded</span>}</p>
                  {child.bill_payer.address && <p>{child.bill_payer.address}</p>}
                  {child.bill_payer.notes && <p className="text-charcoal/70">{child.bill_payer.notes}</p>}
                </div>
              ) : (
                <p className="text-charcoal/70">
                  No bill payer set{child.bill_payer_unlisted_note ? ` — ${child.bill_payer_unlisted_note}` : "."}
                </p>
              )}
            </Panel>
            <Panel id="contacts-family" title="Family" bodyClassName="border-t border-charcoal/10 px-5 py-4 text-sm">
              <p className="text-charcoal/70">Primary contact email</p>
              <p className="break-all text-charcoal">
                {child.primary_contact_email ?? <span className="text-charcoal/70">Not recorded</span>}
              </p>
              <p className="mt-3 text-charcoal/70">Siblings enrolled</p>
              {child.siblings.length === 0 ? (
                <p className="text-charcoal" data-no-siblings>None yet. Siblings share a family account.</p>
              ) : (
                <ul className="mt-1 flex flex-wrap gap-2">
                  {child.siblings.map((s) => (
                    <li key={s.id}>
                      <Link
                        href={`/children/${s.id}`}
                        className="inline-flex rounded-full bg-lilac-100 px-3 py-1 text-sm font-medium text-charcoal hover:bg-lilac-200"
                      >
                        {s.full_name}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <AddSibling childId={child.id} childName={record?.child.preferred_name || child.full_name} />
            </Panel>
          </div>
        </div>
      ),
    },
    {
      key: "bookings",
      label: "Bookings",
      content: (
        <div className="flex max-w-3xl flex-col gap-5">
          <Panel id="bookings-fee" title="Weekly fee" bodyClassName="border-t border-charcoal/10 px-4 py-4 sm:px-5 sm:py-5">
            <WeeklyFeeSummary data={feeSummary} idPrefix="bookings-fee" weekHref={(w) => `/children/${child.id}?tab=bookings&feeWeek=${w}`} />
            <p className="mt-3 text-sm">
              <Link href={`/children/${child.id}?tab=invoices#fee-settings`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                Fee settings — fee agreement, 20 Hours ECE and waivers
              </Link>
            </p>
          </Panel>
          {settling && settling.state !== "hidden" && (
            <Panel
              id="settling-plan"
              title="Settling-in plan"
              description="Visits before and around the start, each with its own days and times. Kept apart from booked sessions, attendance, 20 Hours ECE and fees."
              bodyClassName="border-t border-charcoal/10 px-4 py-4 sm:px-5 sm:py-5"
            >
              {settling.state === "needs_update" ? (
                <p className="text-sm text-charcoal" data-settling-needs-update>Settling-in plans need the latest database update (0146).</p>
              ) : (
                <SettlingPlanEditor plan={settling.plans[child.id]} context={settling.context[child.id]} childName={(record?.child.preferred_name || child.full_name).trim().split(/\s+/)[0]} />
              )}
            </Panel>
          )}
          <Panel
            id="time-away"
            title="Time away"
            description="Weeks or days the family has told you they'll be away. Their bookings don't change."
            bodyClassName="border-t border-charcoal/10 px-5 py-5"
          >
            <TimeAwayPanel
              childId={child.id}
              firstName={(record?.child.preferred_name || child.full_name).trim().split(/\s+/)[0]}
              items={timeAway.items}
              ready={timeAway.ready}
              today={nzTodayDateString()}
              canEdit={child.status === "active"}
            />
          </Panel>
          <Panel
            id="bookings"
            title="Booked sessions"
            description="Usual days and times, Monday to Friday. These feed the booked sessions roll, ratios and the weekly fee."
            bodyClassName="border-t border-charcoal/10 px-5 py-5"
          >
            <ChildEnrolledScheduleForm
              schedule={child.enrolled_schedule}
              onSave={updateChildEnrolledSchedule.bind(null, child.id)}
              onToggleTbc={setChildScheduleTbc.bind(null, child.id)}
              fee={{ agreement: fee.agreement, ctx: fee.ctx, thisWeek }}
            />
          </Panel>
        </div>
      ),
    },
    {
      key: "health",
      label: "Health",
      count: accidents.length,
      content: (
        <div className="flex flex-col gap-5">
          {record ? <HealthSection childId={child.id} status={record.child.allergy_status} allergies={record.allergies} dietary={record.child.dietary_preferences} /> : recordProblem}
          <ChildHealthPanel
            records={accidents}
            childId={child.id}
            usesOwnSunblock={child.uses_own_sunblock}
            sunblockInstructions={child.sunblock_instructions}
          />
        </div>
      ),
    },
    {
      key: "permissions",
      label: "Permissions",
      content: record ? (
        <PermissionsSection childId={child.id} permissions={record.permissions} contacts={record.contacts} isAdmin={record.isAdmin} today={record.today} />
      ) : (
        recordProblem
      ),
    },
    {
      key: "invoices",
      label: "Invoices",
      count: invoices.length,
      content: (
        <div className="flex flex-col gap-5">
          <p className="text-sm text-charcoal/70">
            Fees are calculated and invoiced in Finance — these settings feed that, nothing is worked out separately
            here.{" "}
            <Link href="/finances/fees" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              Open Finance → Fees
            </Link>
          </p>
          <Panel id="fee-settings" title="Fee settings" bodyClassName="flex flex-col gap-5 border-t border-charcoal/10 px-4 py-4 sm:px-5 sm:py-5">
            {!fee.agreementsReady && (
              <p role="alert" className="rounded-xl bg-status-attentionBg px-3 py-2 text-sm text-charcoal">
                Fee agreements need the 0089 database update. Until then, fees use what&apos;s on the child&apos;s record and 20 Hours ECE is treated as not yet verified.
              </p>
            )}
            <WeeklyFeeSummary data={feeSummary} idPrefix="settings-fee" weekHref={(w) => `/children/${child.id}?tab=invoices&feeWeek=${w}`} />
            <section className="flex flex-col gap-3" aria-labelledby="fee-agreement-heading">
              <h3 id="fee-agreement-heading" className="text-base font-semibold text-charcoal">
                Fee agreement and 20 Hours ECE
              </h3>
              <FeeAgreementEditor
                childId={child.id}
                current={fee.agreement}
                bookings={fee.bookings}
                ctx={fee.ctx}
                thisWeek={thisWeek}
                canEdit={fee.canEdit}
                history={fee.agreements}
              />
            </section>
            <section className="flex flex-col gap-3" aria-labelledby="fee-waivers-heading">
              <h3 id="fee-waivers-heading" className="text-base font-semibold text-charcoal">
                Waivers for a week
              </h3>
              <HolidayFeesProvider state={holiday} week={feeWeek}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-child-no-fee>
                  <NoFeeChildButton childId={child.id} week={feeWeek} className="btn-secondary px-3 py-1.5" label="No fees this week…" />
                  {holiday.canManage && <p className="text-sm text-charcoal/70">Makes one whole week free for this child, with a reason their family sees on the invoice.</p>}
                </div>
              </HolidayFeesProvider>
              <FeeWaivers childId={child.id} canEdit={fee.canEdit} thisWeek={feeWeek} waivers={fee.waivers} />
            </section>
          </Panel>
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
            <Panel id="winz" title="WINZ Childcare Subsidy" bodyClassName="border-t border-charcoal/10 px-5 py-5">
              <ChildWinzForm subsidy={child.winz_subsidy} onSave={updateChildWinzSubsidy.bind(null, child.id)} />
            </Panel>
          </div>
          <section aria-labelledby="invoice-history-heading" className="flex flex-col gap-3">
            <h2 id="invoice-history-heading" className="text-base font-semibold text-charcoal">
              Invoice history
            </h2>
            {childNoFeeWeeks.length > 0 && (
              <ul className="flex flex-col divide-y divide-charcoal/10 rounded-2xl border border-charcoal/10 bg-white px-5 text-sm text-charcoal" data-child-no-fee-weeks>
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
            )}
            <ChildInvoicesPanel invoices={invoices} />
          </section>
        </div>
      ),
    },
    ...(photos
      ? [
          {
            key: "photos",
            label: "Photos",
            count: photos.total,
            content: (
              <ChildPhotosTab
                childId={child.id}
                firstName={child.full_name.split(" ")[0]}
                left={child.status !== "active"}
                total={photos.total}
                childMode={photos.childMode}
                search={photos.search}
                uses={photos.uses}
              />
            ),
          },
        ]
      : []),
    {
      key: "notes",
      label: "Notes",
      count: emails.length,
      content: <ChildEmailsPanel childId={child.id} notes={child.notes} history={emails} />,
    },
  ];

  return (
    <ChildProfileShell initialTab={searchParams.tab ?? "overview"} tabKeys={photos ? [...TAB_KEYS, "photos"] : TAB_KEYS} tabTitles={CHILD_TAB_TITLES}>
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-charcoal/70">
          <Link href="/children" className="rounded hover:text-charcoal hover:underline">
            Children
          </Link>
          <ChevronRightIcon className="h-3.5 w-3.5" />
          <span aria-current="page" className="font-medium text-charcoal">
            {child.full_name}
          </span>
        </nav>

        <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <ChildAvatar fullName={child.full_name} roomColor={child.room_color} photoUrl={child.photo_url} size="xl" decorative />
            <div className="min-w-0">
              <h1 className="break-words text-2xl font-semibold tracking-tight text-charcoal md:text-[1.75rem]">
                {child.full_name}
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-charcoal/70">
                <span title={age.detail ?? undefined}>
                  {age.text}
                  {age.estimated && <span className="sr-only"> (estimated)</span>}
                </span>
                <span aria-hidden="true">·</span>
                <span>{child.room_name ?? "No room"}</span>
                <span aria-hidden="true">·</span>
                <StatusPill tone={enrolment.tone}>{enrolment.label}</StatusPill>
              </p>
              {age.estimated && <p className="mt-1 text-xs text-charcoal/70">Date of birth not recorded — age estimated</p>}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link href={recordHref} className="btn-secondary" data-enrolment-record>
              Enrolment record
              {record && record.toConfirm.length > 0 && (
                <span className="rounded-full bg-status-attention px-1.5 text-[11px] font-semibold text-white" title="Still to confirm">
                  {record.toConfirm.length}
                </span>
              )}
            </Link>
            <EditProfileButton>
              <EditIcon className="h-4 w-4" />
              Edit profile
            </EditProfileButton>
            <Link href={emailHref} className="btn-secondary">
              <MailIcon className="h-4 w-4" />
              Email whānau
            </Link>
            {welcome ? (
              <Link href={`/children/welcome?email=${welcome.id}`} className="btn-secondary" data-child-welcome-status={welcome.status}>
                Welcome email: {welcome.held ? "held, needs review" : welcome.scheduledFor ? `scheduled ${formatNzDateTime(welcome.scheduledFor)}` : (WELCOME_STATUS_LABEL[welcome.status] ?? welcome.status).toLowerCase()}
              </Link>
            ) : (
              child.status === "active" && child.start_date && child.start_date >= addDays(nzTodayDateString(), -NEW_ENROLMENT_DAYS) && (
                <Link href={`/children/welcome?child=${child.id}`} className="btn-secondary" data-child-welcome>
                  Prepare welcome email
                </Link>
              )
            )}
            <ChildActionsMenu childId={child.id} fullName={child.full_name} status={child.status} />
          </div>
        </header>

        <ProfileTabs tabs={tabs} />
      </div>

      <ChildEditDrawer
        childId={child.id}
        childName={child.full_name}
        roomColor={child.room_color}
        photoUrl={child.photo_url}
        rooms={rooms}
        billPayerOptions={billPayerOptions}
        contactOptions={(record?.contacts ?? [])
          .filter((c) => !c.forbidden_access)
          .sort((a, b) => Number(b.is_parent_guardian) - Number(a.is_parent_guardian))
          .map((c) => ({ id: c.id, name: c.full_name, relationship: c.relationship, hasEmail: Boolean(c.email), isParent: c.is_parent_guardian }))}
        onSave={updateChildDetails.bind(null, child.id)}
        nsn={nsn.access === "full" ? { value: nsn.nsn } : null}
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
