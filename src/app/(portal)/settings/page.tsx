import Link from "next/link";
import { redirect } from "next/navigation";
import { getSettingsData, type InvoiceJobStatus, type JobRun, type JobRunStatus, type SenderInfo } from "@/lib/data/settings";
import { PageHeader } from "@/components/ui/page-header";
import { StatusPill } from "@/components/ui/status-pill";
import { ChevronRightIcon } from "@/components/icons";
import { UnsavedGuard } from "@/components/checklist/unsaved-guard";
import { ChangePasswordForm } from "@/components/settings/change-password-form";
import { MorningEmailPanel } from "@/components/settings/morning-email";
import { CentreClosureForm, CentreHoursForm, FeeDefaultsForm, MyNameForm } from "@/components/settings/settings-forms";
import { getCentreUsualHours } from "@/lib/data/staff-availability";
import { getAccountsData } from "@/lib/data/accounts";
import { AccountsPanel } from "@/components/settings/accounts-panel";
import { GrowthAccessPanel } from "@/components/settings/growth-access-panel";
import { getAllGrants } from "@/lib/data/growth";
import { BillingSettingsForm } from "@/components/settings/billing-settings-form";
import { getBillingSettings } from "@/lib/invoices/billing-settings";
import { getCurrentProfile } from "@/lib/data/profiles";
import { stripeConfig } from "@/lib/stripe/config";
import { getCardPayments } from "@/lib/data/card-payments";
import { CardPaymentsList } from "@/components/settings/card-payments-list";
import { AiWritingPanel } from "@/components/settings/ai-writing-panel";
import { getAiUsageThisMonth, getAiWritingSettings, getStaffSignatures } from "@/lib/data/ai-writing";
import { cleanKey } from "@/lib/ai/claude";

export const metadata = { title: "Settings" };

export const dynamic = "force-dynamic";

const ROLE_LABEL = { admin: "Admin", manager: "Manager" } as const;

const SECTIONS = [
  { id: "account", label: "My account" },
  { id: "centre", label: "Centre details" },
  { id: "fees", label: "Fees & billing" },
  { id: "users", label: "Users & access" },
  { id: "connections", label: "Connections" },
  { id: "signatures", label: "Email signatures" },
  { id: "ai", label: "AI writing" },
];

function Section({ id, title, scope, children }: { id: string; title: string; scope: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-24 flex-col gap-3">
      <div>
        <h2 id={`${id}-title`} className="text-lg font-semibold text-charcoal">
          {title}
        </h2>
        <p className="mt-0.5 text-sm text-charcoal/70">{scope}</p>
      </div>
      {children}
    </section>
  );
}

function Card({ title, description, children }: { title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="card p-4 sm:p-5">
      <h3 className="text-base font-semibold text-charcoal">{title}</h3>
      {description && <p className="mt-0.5 text-sm text-charcoal/70">{description}</p>}
      <div className="mt-4">{children}</div>
    </div>
  );
}

function Facts({ rows }: { rows: Array<{ label: string; value: React.ReactNode }> }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-[11rem_1fr]">
      {rows.map((r) => (
        <div key={r.label} className="contents">
          <dt className="text-charcoal/70">{r.label}</dt>
          <dd className="-mt-2 break-words text-charcoal sm:mt-0">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Sender({ info }: { info: SenderInfo }) {
  return (
    <>
      <span className="font-medium">{info.address}</span>
      {info.testOnly && <span className="mt-0.5 block text-charcoal/70">Test address — emails only reach the email service&apos;s account owner until a real sending address is set up.</span>}
    </>
  );
}

const NZ_DATE_TIME = new Intl.DateTimeFormat("en-NZ", {
  timeZone: "Pacific/Auckland",
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const NZ_DATE = new Intl.DateTimeFormat("en-NZ", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

function nzDateTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : NZ_DATE_TIME.format(d);
}

function weekLabel(weekStart: string | null): string {
  if (!weekStart) return "";
  const d = new Date(`${weekStart}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? "" : `Week of ${NZ_DATE.format(d)}`;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function InvoiceJobFacts({ job }: { job: InvoiceJobStatus }) {
  const s = job.lastSuccess;
  const p = job.lastProblem;
  return (
    <Facts
      rows={[
        {
          label: "Scheduled for",
          value: (
            <span data-invoice-job="schedule">
              <span className="font-medium">Tuesdays, between 8 and 9am</span>
              <span className="mt-0.5 block text-charcoal/70">
                7–8am during NZ standard time. Drafts that week&apos;s invoices from confirmed hours, or booked hours where none are confirmed yet. Drafts aren&apos;t owed and aren&apos;t emailed. Families set to automatic posting in their Billing &amp; payment settings have theirs issued in the same run, and emailed unless their invoice emails are switched off. While weekly fees are paused, the run creates and issues nothing.
              </span>
              {!job.scheduleAccepted && (
                <span className="mt-1 block">
                  <StatusPill tone="action">Not set up</StatusPill>
                  <span className="mt-0.5 block text-charcoal/70">The job&apos;s secret isn&apos;t set in Vercel, so scheduled runs are turned away.</span>
                </span>
              )}
            </span>
          ),
        },
        {
          label: "Last successful run",
          value: (
            <span data-invoice-job="last-success">
              {s ? (
                <>
                  <span className="font-medium">{nzDateTime(s.finishedAt)}</span>
                  {s.pausedNote && (
                    <span className="mt-0.5 block font-medium text-charcoal" data-invoice-job="paused">
                      {s.pausedNote}
                    </span>
                  )}
                  <span className="mt-0.5 block text-charcoal/70">
                    {[
                      weekLabel(s.weekStartDate),
                      `${plural(s.created, "draft", "drafts")} created`,
                      s.alreadyExisted > 0 ? `${plural(s.alreadyExisted, "family", "families")} already invoiced` : null,
                      s.skippedNoFee > 0 ? `${plural(s.skippedNoFee, "family", "families")} with nothing to pay` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {s.unassignedChildren > 0 && (
                    <span className="mt-0.5 block text-charcoal/70">
                      {s.unassignedChildren === 1
                        ? "1 child has no family set, so wasn't invoiced."
                        : `${s.unassignedChildren} children have no family set, so weren't invoiced.`}
                    </span>
                  )}
                </>
              ) : (
                <>
                  <span className="font-medium">{job.recordsAvailable ? "None recorded yet" : "Not recorded yet"}</span>
                  <span className="mt-0.5 block text-charcoal/70">
                    {job.recordsAvailable
                      ? "Shown here after the next run that drafts invoices without problems."
                      : "Runs are recorded once the latest update is fully in place."}
                  </span>
                </>
              )}
            </span>
          ),
        },
        ...(p
          ? [
              {
                label: "Last run",
                value: (
                  <span data-invoice-job="last-problem">
                    <StatusPill tone="attention">Needs checking</StatusPill>
                    <span className="mt-1 block font-medium">{nzDateTime(p.at)}</span>
                    <span className="mt-0.5 block text-charcoal/70">
                      {[weekLabel(p.weekStartDate), p.failed > 0 ? `${plural(p.created, "draft", "drafts")} created, ${plural(p.failed, "family", "families")} not drafted` : "No drafts created"]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {p.error && <span className="mt-0.5 block break-words text-charcoal/70">{p.error}</span>}
                  </span>
                ),
              },
            ]
          : []),
      ]}
    />
  );
}


/** One scheduled job's latest recorded run (0133). `describe` turns a run's
 * counts into words; runs where nothing was due aren't recorded. */
function JobRunFacts({ id, schedule, scheduleNote, status, describe, emptyNote }: { id: string; schedule: string; scheduleNote: string; status: JobRunStatus; describe: (r: JobRun) => string; emptyNote: string }) {
  const latest = status.latest;
  const problem = latest && !latest.succeeded ? latest : null;
  const ok = status.lastSuccess;
  return (
    <Facts
      rows={[
        {
          label: "Scheduled for",
          value: (
            <span data-job-run={`${id}-schedule`}>
              <span className="font-medium">{schedule}</span>
              <span className="mt-0.5 block text-charcoal/70">{scheduleNote}</span>
            </span>
          ),
        },
        {
          label: "Last successful run",
          value: (
            <span data-job-run={`${id}-last-success`}>
              {ok ? (
                <>
                  <span className="font-medium">{nzDateTime(ok.at)}</span>
                  <span className="mt-0.5 block text-charcoal/70">{describe(ok)}</span>
                </>
              ) : (
                <>
                  <span className="font-medium">None recorded yet</span>
                  <span className="mt-0.5 block text-charcoal/70">{emptyNote}</span>
                </>
              )}
            </span>
          ),
        },
        ...(problem
          ? [
              {
                label: "Last run",
                value: (
                  <span data-job-run={`${id}-last-problem`}>
                    <StatusPill tone="attention">Needs checking</StatusPill>
                    <span className="mt-1 block font-medium">{nzDateTime(problem.at)}</span>
                    <span className="mt-0.5 block text-charcoal/70">{describe(problem)}</span>
                    {problem.error && <span className="mt-0.5 block break-words text-charcoal/70">{problem.error}</span>}
                  </span>
                ),
              },
            ]
          : []),
      ]}
    />
  );
}

function sendRunWords(r: JobRun): string {
  return [
    `${plural(r.done, "invoice", "invoices")} sent`,
    r.failed > 0 ? `${r.failed} not sent` : null,
    r.left > 0 ? `${r.left} left for the next run` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function morningRunWords(r: JobRun): string {
  return [`Sent to ${plural(r.done, "person", "people")}`, r.failed > 0 ? `${r.failed} not sent` : null].filter(Boolean).join(" · ");
}

export default async function SettingsPage() {
  const stripe = stripeConfig();
  const [me, billing, cardPayments, data, centreHours, accounts, aiSettings, aiUsage, signatures] = await Promise.all([
    getCurrentProfile(),
    getBillingSettings(),
    getCardPayments({ limit: 12 }),
    getSettingsData(),
    getCentreUsualHours().catch(() => ({ opens: null, closes: null })),
    getAccountsData().catch(() => null),
    getAiWritingSettings(),
    getAiUsageThisMonth(),
    getStaffSignatures(),
  ]);
  if (!data) redirect("/login");
  const growthGrants = data.me.role === "admin" ? await getAllGrants().catch(() => ({ ready: false, grants: [] })) : null;

  return (
    <UnsavedGuard>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
        <div className="flex flex-col gap-4">
          <PageHeader title="Settings" description="Your account, the centre's details, fees and connected services." />
          <nav aria-label="Settings sections" className="flex flex-wrap gap-2">
            {SECTIONS.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="inline-flex min-h-[36px] items-center rounded-full border border-charcoal/15 bg-white px-3.5 text-sm font-medium text-charcoal hover:bg-lilac-50">
                {s.label}
              </a>
            ))}
          </nav>
        </div>

        <Section id="account" title="My account" scope={`Only affects you — the account signed in as ${data.me.email}.`}>
          <Card title="Your details">
            <MyNameForm name={data.me.name} />
          </Card>
          <Card title="Sign-in">
            <Facts
              rows={[
                { label: "Email", value: <><span className="font-medium">{data.me.email}</span><span className="mt-0.5 block text-charcoal/70">You sign in with this. It can&apos;t be changed here.</span></> },
                { label: "Access", value: <span className="font-medium">{ROLE_LABEL[data.me.role]}</span> },
              ]}
            />
          </Card>
          <Card title="Password" description="If more than one person signs in with this account, they'll all need the new password.">
            <ChangePasswordForm />
          </Card>
          <Card title="Morning email" description="Home, in your inbox before the day starts.">
            <MorningEmailPanel on={data.morningEmail.on} available={data.morningEmail.available} canUse={data.me.role === "admin"} email={data.me.email} />
            {data.me.role === "admin" && (
              <div className="mt-4 border-t border-charcoal/10 pt-4">
                <JobRunFacts
                  id="morning"
                  schedule="Weekdays at 7am"
                  scheduleNote="Sent to admin logins that turned it on. Nothing is sent to families or staff."
                  status={data.morningJob}
                  describe={morningRunWords}
                  emptyNote="Recorded here after the first morning it's sent."
                />
              </div>
            )}
          </Card>
        </Section>

        <Section id="centre" title="Centre details" scope="Centre-wide — changes apply for everyone.">
          <p className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm text-charcoal" data-handbook-link>
            <span>Whānau handbook: the public guide for families at earlydesk.nz/handbook.</span>
            <Link href="/settings/handbook" className="btn-secondary min-h-[40px]">Edit handbook</Link>
          </p>
          <Card
            title="Christmas closure"
            description={
              <>
                Shown on the Calendar and used for Marketing post ideas. The same dates appear in{" "}
                <Link href="/marketing/settings" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                  Marketing settings
                </Link>
                .
              </>
            }
          >
            <CentreClosureForm lastDayOpen={data.closure.lastDayOpen} reopening={data.closure.reopening} />
          </Card>
          <Card
            title="Usual opening hours"
            description="Used for opening and closing duties on the Roster. Calendar reduced hours and part-day closures still change them on their own dates."
          >
            <CentreHoursForm hours={centreHours} />
          </Card>
          <Card title="On emails and invoices" description="These are part of the site's setup and can't be changed here.">
            <Facts
              rows={[
                { label: "Centre name", value: <><span className="font-medium">Beach Kids</span><span className="mt-0.5 block text-charcoal/70">At the top of family emails, invoices and statements.</span></> },
                { label: "Family emails from", value: <Sender info={data.centre.familyEmailsFrom} /> },
                { label: "Phone on invoices", value: <span className="font-medium">{data.centre.phone}</span> },
              ]}
            />
          </Card>
        </Section>

        <Section id="fees" title="Fees & billing" scope="Centre-wide — used for every child's weekly fee.">
          <Card title="Fee settings">
            <FeeDefaultsForm settings={data.fees} />
          </Card>
          <Card title="When a change takes effect">
            <ul className="flex list-disc flex-col gap-2 pl-5 text-sm text-charcoal">
              <li>Weekly fees are worked out from these settings whenever they&apos;re shown, so a saved change shows straight away — including earlier weeks that haven&apos;t been invoiced.</li>
              <li>Invoices keep the amounts they were created with. Draft, sent and paid invoices don&apos;t change. To re-bill a week, void its invoice and create it again.</li>
              <li>Invoices created after you save use the new settings, including the drafts made automatically each Tuesday morning.</li>
              <li>Children with their own hourly rate or a set weekly amount keep it.</li>
            </ul>
            <Link href="/finances/fees" className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
              See this week&apos;s fees <ChevronRightIcon className="h-3.5 w-3.5" />
            </Link>
          </Card>
          <Card title="Weekly draft invoices" description="Creates each week's drafts for you to review. It issues and emails an invoice itself only for a family you've set to automatic posting, and creates nothing while weekly fees are paused.">
            <InvoiceJobFacts job={data.invoiceJob} />
            <Link href="/finances/invoices" className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
              Review invoices <ChevronRightIcon className="h-3.5 w-3.5" />
            </Link>
          </Card>
          <Card title="Scheduled invoice sending" description="Sends approved invoices at the time you scheduled them.">
            <JobRunFacts
              id="send"
              schedule="Every 5 minutes, when a scheduled invoice is due"
              scheduleNote="Only approved invoices with a send time are sent. Drafts are never sent."
              status={data.sendJob}
              describe={sendRunWords}
              emptyNote="Recorded here after a run that had something to send. Runs need the latest database update to be recorded."
            />
          </Card>
          <Card title="Invoices & payments" description="Shown on every invoice email, PDF and payment page.">
            <BillingSettingsForm settings={billing} canEdit={me?.role === "admin"} stripe={{ mode: stripe.mode, ready: stripe.ready, problems: stripe.problems }} />
            <CardPaymentsList rows={cardPayments} />
            <p className="mt-3 text-sm text-charcoal/80">
              Invoices are sent from <Sender info={data.centre.invoicesFrom} />.
            </p>
          </Card>
        </Section>

        <Section id="users" title="Users & access" scope="Who can sign in to Earlydesk, and what each login can see.">
          {accounts ? (
            <AccountsPanel accounts={accounts.accounts} staff={accounts.staff} canManage={accounts.canManage} state={accounts.state} />
          ) : (
            <p className="card p-4 text-sm text-charcoal/70">The list of logins couldn&apos;t be loaded. Refresh the page.</p>
          )}
          {accounts && growthGrants && (
            <div className="mt-4">
              <GrowthAccessPanel accounts={accounts.accounts} staff={accounts.staff} grants={growthGrants.grants} ready={growthGrants.ready} />
            </div>
          )}
          {data.me.role === "admin" && (
            <p className="mt-3 text-sm text-charcoal/80">
              Family logins for the family app are managed separately.{" "}
              <Link href="/settings/families" className="font-medium text-lilac-700 underline-offset-4 hover:underline" data-families-link>
                Settings → Families
              </Link>
            </p>
          )}
          {data.me.role === "admin" && (
            <p className="mt-2 text-sm text-charcoal/80">
              The wording of each child permission is the same for every child.{" "}
              <Link href="/settings/permission-wording" className="font-medium text-lilac-700 underline-offset-4 hover:underline" data-permission-wording-link>
                Settings → Permission wording
              </Link>
            </p>
          )}
        </Section>

        <Section id="connections" title="Connections" scope="Services Earlydesk works with. Each is managed in one place.">
          <ul aria-label="Connections" className="card divide-y divide-charcoal/10 overflow-hidden">
            {data.connections.map((c) => (
              <li key={c.key} data-connection={c.key} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-3 sm:px-5">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-charcoal">{c.name}</span>
                    <StatusPill tone={c.tone}>{c.status}</StatusPill>
                  </span>
                  <span className="mt-0.5 block break-words text-sm text-charcoal/70">{c.detail}</span>
                </span>
                <Link href={c.href} className="inline-flex shrink-0 items-center gap-1 self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline sm:self-center">
                  {c.linkLabel} <ChevronRightIcon className="h-3.5 w-3.5" />
                </Link>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="signatures" title="Email signatures" scope="Formatted signatures for emails sent from the Business Inbox. Designed emails like invoices keep their own layout.">
          <div className="card flex flex-col gap-2 px-4 py-4 text-sm text-charcoal sm:flex-row sm:items-center sm:justify-between sm:px-5" data-signatures-link>
            <span>The centre signature, a default for each mailbox address, and each person&apos;s own, with a live preview.</span>
            <Link href="/settings/email-signatures" className="inline-flex shrink-0 items-center gap-1 font-medium text-lilac-700 underline-offset-4 hover:underline">
              Email signatures <ChevronRightIcon className="h-3.5 w-3.5" />
            </Link>
          </div>
        </Section>

        <Section id="ai" title="AI writing" scope="Centre-wide. Drafts emails for staff to check and send; it never sends anything itself. Only an admin can change these settings.">
          <AiWritingPanel
            settings={aiSettings}
            usage={aiUsage}
            signatures={signatures}
            canEdit={me?.role === "admin"}
            keyConfigured={Boolean(cleanKey(process.env.ANTHROPIC_API_KEY))}
            myStaffId={(me as { staff_id?: string | null } | null)?.staff_id ?? null}
          />
        </Section>
      </div>
    </UnsavedGuard>
  );
}
