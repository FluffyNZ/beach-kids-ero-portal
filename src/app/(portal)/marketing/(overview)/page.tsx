import Link from "next/link";
import { MarketingPage } from "@/components/marketing/marketing-page";
import { ReadinessStrip } from "@/components/marketing/readiness-strip";
import { PostingProgress } from "@/components/marketing/posting-progress";
import { PostRow } from "@/components/marketing/post-row";
import { IdeaActions } from "@/components/marketing/idea-start-button";
import { Panel } from "@/components/ui/panel";
import { EmptyState } from "@/components/ui/empty-state";
import {
  getEnquirySourceSummary,
  getMarketingConnections,
  getMarketingIdeas,
  getMarketingPosts,
  getMarketingSettings,
  getPublishingProof,
  getPublishingSetup,
  postingProgress,
} from "@/lib/data/marketing";
import { summarisePost } from "@/lib/marketing/post-summary";
import { pickSuggestions } from "@/lib/marketing/ideas";
import { todayIso } from "@/lib/marketing/timezone";
import { mondayOfDateString } from "@/lib/utils";
import { enquirySourceLabel } from "@/lib/enquiry-source";
import type { EnquiryReportedSource } from "@/lib/types";

export const metadata = { title: "Marketing" };

export const dynamic = "force-dynamic";

export default async function MarketingOverviewPage() {
  const nowMs = Date.now();
  const today = todayIso();
  const [posts, connections, proof, settings, ideas, enquirySources] = await Promise.all([
    getMarketingPosts(),
    getMarketingConnections(),
    getPublishingProof(),
    getMarketingSettings(),
    getMarketingIdeas(),
    getEnquirySourceSummary(),
  ]);
  const setup = getPublishingSetup();
  const setupComplete = setup.metaAppId && setup.metaAppSecret && setup.siteUrl && setup.tokenKey && setup.cronSecret;

  const rows = posts.map((p) => summarisePost(p, nowMs, today));
  const attention = rows.filter((r) => r.state === "attention");
  const upcoming = rows.filter((r) => r.state === "scheduled" || r.state === "publishing").sort((a, b) => a.sortIso.localeCompare(b.sortIso));
  const drafts = rows
    .filter((r) => r.state === "draft" || r.state === "planned")
    .sort((a, b) => Number(Boolean(b.outdated)) - Number(Boolean(a.outdated)) || (a.state === "planned" && b.state === "planned" ? a.sortIso.localeCompare(b.sortIso) : 0));
  const recent = rows
    .filter((r) => r.results.some((x) => x.status === "published"))
    .sort((a, b) => b.sortIso.localeCompare(a.sortIso))
    .slice(0, 4);
  const suggestions = pickSuggestions(ideas, 3);
  const progress = postingProgress(posts, settings, today, mondayOfDateString(today));

  return (
    <MarketingPage title="Marketing" description="Plan and share Beach Kids on Facebook and Instagram.">
      <div className="flex flex-col gap-4 lg:flex-row">
        <ReadinessStrip connections={connections} proof={proof} setupComplete={setupComplete} />
        <PostingProgress progress={progress} />
      </div>

      {attention.length > 0 && (
        <Panel title="Needs attention" count={attention.length} bodyClassName="">
          <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
            {attention.map((p) => (
              <PostRow key={p.id} post={p} showLinks />
            ))}
          </ul>
        </Panel>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel title="Next to publish" count={upcoming.length || undefined} action={upcoming.length > 5 ? { label: "Planner", href: "/marketing/planner" } : undefined} className="lg:col-start-1" bodyClassName="">
          {upcoming.length === 0 ? (
            <div className="flex flex-col gap-3 border-t border-charcoal/10 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium text-charcoal">Plan your next post</p>
                <p className="mt-0.5 text-sm text-charcoal/70">
                  Nothing is scheduled.{drafts.length > 0 ? " Finish a draft below, or start something new." : " Start from an idea, or write a post from scratch."}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Link href="/marketing/ideas" className="btn-secondary px-3 py-1.5">
                  Browse ideas
                </Link>
                <Link href="/marketing/posts/new" className="btn-ghost px-3 py-1.5">
                  Create post
                </Link>
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
              {upcoming.slice(0, 5).map((p) => (
                <PostRow key={p.id} post={p} />
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Drafts to finish" count={drafts.length || undefined} action={drafts.length > 5 ? { label: "All drafts", href: "/marketing/posts?status=draft" } : undefined} className="lg:col-start-1" bodyClassName="">
          {drafts.length === 0 ? (
            <EmptyState title="No drafts" description="Drafts you start will wait here with their next step." className="border-t border-charcoal/10" />
          ) : (
            <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
              {drafts.slice(0, 5).map((p) => (
                <PostRow key={p.id} post={p} />
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Suggested for Beach Kids"
          action={{ label: "All ideas", href: "/marketing/ideas" }}
          className="lg:col-start-2 lg:row-span-3 lg:row-start-1"
          bodyClassName=""
        >
          {suggestions.length === 0 ? (
            <EmptyState title="No new suggestions" description="Every current idea has been used or set aside." className="border-t border-charcoal/10" />
          ) : (
            <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
              {suggestions.map((s) => (
                <li key={s.key} className="flex flex-col gap-2 px-5 py-4">
                  <p className="text-sm font-semibold text-charcoal">{s.title}</p>
                  <p className="text-sm text-charcoal/80">{s.why}</p>
                  {s.source && (
                    <Link href={s.source.href} className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
                      View on the {s.source.label}
                    </Link>
                  )}
                  <IdeaActions ideaKey={s.key} actionHref={s.actionHref} actionLabel={s.actionLabel} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Recent posts" action={{ label: "All published", href: "/marketing/posts?status=published" }} className="lg:col-start-1" bodyClassName="">
          {recent.length === 0 ? (
            <EmptyState title="Nothing published yet" description="Confirmed posts appear here with links to Facebook and Instagram." className="border-t border-charcoal/10" />
          ) : (
            <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
              {recent.map((p) => (
                <PostRow key={p.id} post={p} showLinks />
              ))}
            </ul>
          )}
          {enquirySources && (
            <p className="border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal/80">
              Families who said how they heard about Beach Kids:{" "}
              {(Object.entries(enquirySources.bySource) as [EnquiryReportedSource, number][])
                .sort((a, b) => b[1] - a[1])
                .map(([k, n]) => `${enquirySourceLabel(k)} ${n}`)
                .join(" · ")}
              . From {enquirySources.recorded} of {enquirySources.total} enquiries with an answer recorded.{" "}
              <Link href="/email/enquiries" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                Enquiries
              </Link>
            </p>
          )}
        </Panel>
      </div>
    </MarketingPage>
  );
}
