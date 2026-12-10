import { Suspense } from "react";
import { getCurrentProfile } from "@/lib/data/profiles";
import {
  getHeaderInfo,
  getTodayOverview,
  getAttentionItems,
  getComingUp,
  getActivityEntries,
  type AttentionItem,
} from "@/lib/data/home-dashboard";
import { DashboardHeader } from "@/components/home/dashboard-header";
import { Metric, NeedsAttentionMetric, TodayPanel } from "@/components/home/today-panel";
import { AttentionList } from "@/components/home/attention-list";
import { RoomOverview } from "@/components/home/room-overview";
import { ComingUp } from "@/components/home/coming-up";
import { QuickActions } from "@/components/home/quick-actions";
import { RecentActivity } from "@/components/home/recent-activity";
import { NewEmailsCard } from "@/components/home/new-emails-card";
import { Panel } from "@/components/ui/panel";

export const metadata = { title: "Home" };

export const dynamic = "force-dynamic";

// The Earlydesk Home screen — the operational "what's happening today and
// what needs doing" view for Beach Kids. Everything shown comes from real
// records; where a record doesn't exist yet (no roster this week, no
// attendance sign-in) it says so rather than showing a misleading zero.
// All dates are worked out in NZ time (see lib/data/home-dashboard.ts).
//
// Speed: Today and Rooms today are sent as soon as they're ready. Needs
// attention, Coming up and Recent activity load separately (each in its own
// Suspense boundary) and appear when they arrive, so the rooms never wait
// for them.
//
// Layout: on phones it's a single column in priority order — Today, Needs
// attention, Rooms, Coming up, Quick actions, Recent activity. On large
// screens the main column holds attention / rooms / activity and the right
// column stacks Coming up and Quick actions. (The ERO readiness overview
// lives at the top of /checklist; the weekly booked-sessions roll lives at
// /roster/attendance-roll.)
export default async function DashboardPage() {
  // Start everything at once; only the profile and today's overview are
  // waited for here.
  const overviewP = getTodayOverview();
  const attentionP = overviewP.then((o) => getAttentionItems(o));
  // Rejections are handled where each promise is awaited (inside its own
  // section); these stop an unawaited failure being reported twice.
  attentionP.catch(() => {});
  const comingUpP = (async () => getComingUp(getHeaderInfo(null).today))();
  comingUpP.catch(() => {});
  const activityP = getActivityEntries(6);
  activityP.catch(() => {});
  const [profile, overview] = await Promise.all([getCurrentProfile(), overviewP]);
  const header = getHeaderInfo(profile?.full_name);

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6">
      <DashboardHeader greeting={header.greeting} dateLabel={header.dateLabel} centreName="Beach Kids Waihi" />

      <TodayPanel
        overview={overview}
        attentionMetric={
          <Suspense fallback={<Metric label="Needs attention" value="…" note="Checking…" />}>
            <AttentionMetricSection items={attentionP} />
          </Suspense>
        }
      />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 lg:row-start-1">
          <Suspense fallback={<SectionLoading id="needs-attention" title="Needs attention" />}>
            <AttentionSection items={attentionP} />
          </Suspense>
        </div>
        <div className="lg:col-span-2 lg:row-start-2">
          <RoomOverview
            rooms={overview.rooms}
            weekStart={overview.weekStart}
            rosterEntered={overview.rosterEntered}
            closedReason={overview.closedReason}
          />
        </div>
        <div className="flex flex-col gap-6 lg:col-start-3 lg:row-span-3 lg:row-start-1">
          {/* Only shown to logins with Business Inbox access. */}
          <NewEmailsCard />
          <Suspense fallback={<SectionLoading id="coming-up" title="Coming up" description="Next 14 days" />}>
            <ComingUpSection data={comingUpP} today={header.today} />
          </Suspense>
          <QuickActions />
        </div>
        <div className="lg:col-span-2 lg:col-start-1 lg:row-start-3">
          <Suspense fallback={<SectionLoading id="recent-activity" title="Recent activity" description="Latest changes to your ERO self-review." />}>
            <ActivitySection entries={activityP} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

async function AttentionMetricSection({ items }: { items: Promise<AttentionItem[]> }) {
  const list = await items;
  return <NeedsAttentionMetric attentionCount={list.length} urgentCount={list.filter((a) => a.urgency === "high").length} />;
}

async function AttentionSection({ items }: { items: Promise<AttentionItem[]> }) {
  return <AttentionList items={await items} />;
}

async function ComingUpSection({ data, today }: { data: ReturnType<typeof getComingUp>; today: string }) {
  const comingUp = await data;
  return <ComingUp items={comingUp.items} centreEvents={comingUp.centreEvents} today={today} />;
}

async function ActivitySection({ entries }: { entries: ReturnType<typeof getActivityEntries> }) {
  return <RecentActivity entries={await entries} />;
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
