import { Suspense } from "react";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getHeaderInfo, getTodayOverview, getComingUp } from "@/lib/data/home-dashboard";
import { getEndOfDay, getHomeTasks, getJobs, getNeedsYou, jobsUnreadable, loadFeeWeek, needsYouUnreadable, type EndOfDay, type HomeTasks, type JobTile, type NeedsYou } from "@/lib/data/home-desk";
import { BeforeYouGo } from "@/components/home/before-you-go";
import { isEndOfDay } from "@/lib/home/desk";
import { nzParts } from "@/lib/nz-time";
import { DashboardHeader } from "@/components/home/dashboard-header";
import { HomeSearch } from "@/components/home/home-search";
import { JobsStrip, JobsStripLoading } from "@/components/home/jobs-strip";
import { AttentionList } from "@/components/home/attention-list";
import { TodayCard } from "@/components/home/today-card";
import { ComingUp } from "@/components/home/coming-up";
import { NewFamilies } from "@/components/home/new-families";
import { SettlingVisitsCard } from "@/components/home/settling-visits";
import { getSettlingVisitsBetween } from "@/lib/data/settling";
import { getWelcomeWork } from "@/lib/data/welcome-families";
import { CertificateAlerts } from "@/components/staff/certificate-renewals";
import { getPayParityHome } from "@/lib/data/pay-parity-home";
import type { PpComingUpItem } from "@/lib/pay-parity/home";
import { TasksCard } from "@/components/home/tasks-card";
import { NewEmailsCard } from "@/components/home/new-emails-card";
import { Panel } from "@/components/ui/panel";
import { MomentsSection } from "@/components/home/moments";
import { getPhotoAccess } from "@/lib/data/photo-access";
import { getFeed, getReviewQueue, type FeedPage } from "@/lib/data/moments";
import { getBillingSettings } from "@/lib/invoices/billing-settings";
import { mondayOfDateString } from "@/lib/utils";

export const metadata = { title: "Home" };

export const dynamic = "force-dynamic";
// Organise asks Claude for suggestions, which can take several seconds.
export const maxDuration = 60;

// The Earlydesk Home screen for management — a working desk: where each
// weekly job is up to, what needs a decision, what today looks like, what's
// coming and the open tasks. Everything shown comes from real records and
// Home only reads; where something couldn't be read it says so rather than
// looking fine. All dates are worked out in NZ time. (Kaiako logins never
// reach this page — the portal layout sends them to /my.)
//
// Speed: the header and Today are sent as soon as Today is ready. The jobs,
// Needs you, Coming up and Tasks each load in their own Suspense boundary
// and appear when they arrive. This week's fees are read once and shared by
// the Fees job and Needs you.
//
// Layout: on phones it's one column — jobs, Needs you, Today, Coming up,
// Tasks, email. On large screens the main column holds Needs you and
// Coming up; the side column holds Today, Tasks and the unread email card.
export default async function DashboardPage() {
  // Start everything at once; only the profile and today's overview are
  // waited for here.
  const today = getHeaderInfo(null).today;
  const overviewP = getTodayOverview();
  const feeWeekP = loadFeeWeek(mondayOfDateString(today));
  // A section whose loading breaks says so in its own place; the rest of
  // Home still shows. (Needs you then lists every area as not checked.)
  const profileP = getCurrentProfile();
  const needsYouP = Promise.all([overviewP, profileP])
    .then(([o, me]) => getNeedsYou(o, feeWeekP, {
      payParity: me?.role === "admin" && (me as { active?: boolean }).active !== false,
      safety: me?.role === "admin" && (me as { active?: boolean }).active !== false,
      registration: (me?.role === "admin" || me?.role === "manager") && (me as { active?: boolean }).active !== false,
    }))
    .catch(() => needsYouUnreadable());
  const jobsP = getJobs(today, feeWeekP).catch(() => jobsUnreadable(today));
  const comingUpP = (async () => getComingUp(today))().catch(() => null);
  // New families (welcome emails): manager and admin logins; nothing is read for anyone else.
  const newFamiliesP = getWelcomeWork().catch((): Awaited<ReturnType<typeof getWelcomeWork>> => ({ state: "hidden" }));
  // Pay parity reminders (0119+): admin (payroll) logins only; nothing is even read for anyone else.
  const payParityP = profileP.then((me) => (me?.role === "admin" && (me as { active?: boolean }).active !== false ? getPayParityHome().then((h) => h.comingUp) : [])).catch(() => []);
  // Settling visits today, and plans changed since the welcome (0146): manager and admin logins only.
  const settlingP = getSettlingVisitsBetween(today, today).catch(() => null);
  const tasksP = getHomeTasks(5).catch((): HomeTasks => ({ items: [], total: 0, failed: true }));
  // Moments (Photos stage 3): only for logins given photo access; nothing is read for anyone else.
  const momentsP: Promise<{ centreName: string; page: FeedPage | null; review: number; canShare: boolean } | null> = getPhotoAccess()
    .then(async (a) => {
      if (!a.ready || !(a.view || a.manage)) return null;
      const [settings, page, review] = await Promise.all([getBillingSettings().catch(() => null), getFeed({ limit: 3 }).catch(() => null), a.manage ? getReviewQueue().catch(() => []) : Promise.resolve([])]);
      return { centreName: settings?.centreName ?? "the centre", page, review: review.length, canShare: a.upload };
    })
    .catch(() => null);
  const [profile, overview] = await Promise.all([profileP, overviewP]);
  const header = getHeaderInfo(profile?.full_name);
  // From 3pm on a day the centre is open: Before you go (unfinished today, and the next day).
  const eodP = isEndOfDay(nzParts(new Date()), Boolean(overview.closedReason)) ? getEndOfDay(overview).catch(() => null) : null;

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6">
      <DashboardHeader greeting={header.greeting} dateLabel={header.dateLabel} centreName="Beach Kids Waihi" search={<HomeSearch />} />

      <Suspense fallback={<JobsStripLoading />}>
        <JobsSection jobs={jobsP} />
      </Suspense>

      {/* Two columns on large screens. On phones both columns dissolve
          (display: contents) and the cards are put in reading order:
          Needs you, Today, Coming up, Tasks, email. */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <div className="contents lg:col-span-2 lg:flex lg:min-w-0 lg:flex-col lg:gap-6">
          {eodP && (
            <div className="order-1 min-w-0 empty:hidden lg:order-none">
              <Suspense fallback={<SectionLoading id="before-you-go" title="Before you go" />}>
                <BeforeYouGoSection data={eodP} />
              </Suspense>
            </div>
          )}
          <div className="order-1 min-w-0 lg:order-none">
            <Suspense fallback={<SectionLoading id="needs-you" title="Needs you" />}>
              <NeedsYouSection data={needsYouP} />
            </Suspense>
          </div>
          {/* Only there when a family needs a welcome, a draft is unfinished or a delivery needs a look. */}
          <div className="order-1 min-w-0 empty:hidden lg:order-none">
            <Suspense fallback={null}>
              <NewFamiliesSection data={newFamiliesP} />
            </Suspense>
          </div>
          <div className="order-3 min-w-0 empty:hidden lg:order-none">
            <Suspense fallback={null}>
              <MomentsBlock data={momentsP} />
            </Suspense>
          </div>
          <div className="order-3 min-w-0 lg:order-none">
            <Suspense fallback={<SectionLoading id="coming-up" title="Coming up" description="Next 14 days" />}>
              <ComingUpSection data={comingUpP} payParity={payParityP} today={header.today} />
            </Suspense>
          </div>
        </div>
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-6">
          <div className="order-2 min-w-0 lg:order-none">
            <TodayCard overview={overview} />
          </div>
          <div className="order-2 min-w-0 empty:hidden lg:order-none">
            <Suspense fallback={null}>
              <SettlingSection data={settlingP} />
            </Suspense>
          </div>
          <div className="order-4 min-w-0 lg:order-none">
            <Suspense fallback={<SectionLoading id="home-tasks" title="Tasks" />}>
              <TasksSection data={tasksP} />
            </Suspense>
          </div>
          {/* Only shown to logins with Business Inbox access. */}
          <div className="order-5 min-w-0 empty:hidden lg:order-none">
            <NewEmailsCard />
          </div>
        </div>
      </div>
    </div>
  );
}

async function NewFamiliesSection({ data }: { data: Promise<Awaited<ReturnType<typeof getWelcomeWork>>> }) {
  const work = await data;
  return work.state === "ready" ? <NewFamilies rows={work.attention} /> : null;
}

async function SettlingSection({ data }: { data: Promise<Awaited<ReturnType<typeof getSettlingVisitsBetween>> | null> }) {
  const s = await data;
  return s?.state === "ready" ? <SettlingVisitsCard visits={s.visits} changed={s.changed} /> : null;
}

async function JobsSection({ jobs }: { jobs: Promise<JobTile[]> }) {
  return <JobsStrip jobs={await jobs} />;
}

async function BeforeYouGoSection({ data }: { data: Promise<EndOfDay | null> }) {
  const eod = await data;
  if (!eod) {
    return (
      <Panel id="before-you-go" title="Before you go">
        <p role="alert" data-eod-failed className="border-t border-charcoal/10 bg-status-actionBg px-5 py-3 text-sm text-charcoal">
          Before you go couldn&apos;t be loaded. Refresh the page to try again.
        </p>
      </Panel>
    );
  }
  return <BeforeYouGo data={eod} />;
}

async function NeedsYouSection({ data }: { data: Promise<NeedsYou> }) {
  const needs = await data;
  return <AttentionList items={needs.items} clear={needs.clear} failed={needs.failed} />;
}

async function ComingUpSection({ data, payParity, today }: { data: Promise<Awaited<ReturnType<typeof getComingUp>> | null>; payParity: Promise<PpComingUpItem[]>; today: string }) {
  const [comingUp, pp] = await Promise.all([data, payParity]);
  const certificates = <Suspense fallback={null}><CertificateAlerts /></Suspense>;
  if (!comingUp) {
    return (
      <Panel id="coming-up" title="Coming up" description="Next 14 days" action={{ label: "View calendar", href: "/calendar" }}>
        {certificates}
        <p role="alert" data-coming-up-failed className="border-t border-charcoal/10 bg-status-actionBg px-5 py-3 text-sm text-charcoal">
          Coming up couldn&apos;t be loaded. Refresh the page to try again, or check the Calendar.
        </p>
      </Panel>
    );
  }
  return <ComingUp items={comingUp.items} centreEvents={comingUp.centreEvents} today={today} payParity={pp} certificates={certificates} />;
}

async function MomentsBlock({ data }: { data: Promise<{ centreName: string; page: FeedPage | null; review: number; canShare: boolean } | null> }) {
  const m = await data;
  if (!m) return null;
  if (!m.page) {
    return (
      <Panel id="moments" title={`Moments at ${m.centreName}`} action={{ label: "View all", href: "/photos?view=feed" }}>
        <p role="alert" className="border-t border-charcoal/10 bg-status-actionBg px-5 py-3 text-sm text-charcoal" data-moments-failed>
          Moments couldn&apos;t be loaded. Open Photos to see them.
        </p>
      </Panel>
    );
  }
  return <MomentsSection centreName={m.centreName} posts={m.page.posts} reviewCount={m.review} canShare={m.canShare} more={Boolean(m.page.next)} />;
}

async function TasksSection({ data }: { data: Promise<HomeTasks> }) {
  return <TasksCard tasks={await data} />;
}

/** Same panel, while its contents load. */
function SectionLoading({ id, title, description }: { id: string; title: string; description?: string }) {
  return (
    <Panel id={id} title={title} description={description}>
      <div className="flex flex-col gap-2 border-t border-charcoal/10 px-5 py-4" aria-busy="true" aria-live="polite">
        <span className="sr-only">Loading {title.toLowerCase()}…</span>
        <span className="h-3 w-2/3 animate-pulse rounded bg-charcoal/[0.06]" />
        <span className="h-3 w-1/2 animate-pulse rounded bg-charcoal/[0.06]" />
      </div>
    </Panel>
  );
}
