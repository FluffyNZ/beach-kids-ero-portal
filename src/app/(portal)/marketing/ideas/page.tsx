import Link from "next/link";
import { MarketingPage } from "@/components/marketing/marketing-page";
import { IdeaActions } from "@/components/marketing/idea-start-button";
import { Panel } from "@/components/ui/panel";
import { EmptyState } from "@/components/ui/empty-state";
import { getMarketingIdeas } from "@/lib/data/marketing";
import { IDEA_GROUPS } from "@/lib/marketing/ideas";

export const metadata = { title: "Marketing ideas" };

export const dynamic = "force-dynamic";

export default async function MarketingIdeasPage() {
  const ideas = await getMarketingIdeas();

  return (
    <MarketingPage
      title="Ideas"
      description="Starting points built from confirmed dates and centre information. Each draft starts without invented details — you add what's been confirmed."
    >
      <div className="flex flex-col gap-6">
        {IDEA_GROUPS.map((g) => {
          const list = ideas.filter((i) => i.group === g.key);
          return (
            <Panel key={g.key} id={`ideas-${g.key}`} title={g.label} description={g.description} bodyClassName="">
              {list.length === 0 ? (
                <EmptyState
                  title="Nothing here right now"
                  description={g.key === "events" ? "Public holidays in the next six weeks and your closure dates appear here." : "Ideas you've started or set aside return next month."}
                  className="border-t border-charcoal/10"
                />
              ) : (
                <ul className="grid grid-cols-1 border-t border-charcoal/10 md:grid-cols-2">
                  {list.map((idea, i) => (
                    <li
                      key={idea.key}
                      className={`flex min-w-0 flex-col gap-3 border-charcoal/10 px-5 py-4 ${i > 0 ? "border-t" : ""} ${i === 1 ? "md:border-t-0" : ""} ${i % 2 === 1 ? "md:border-l" : ""}`}
                    >
                      <div>
                        <h3 className="text-sm font-semibold text-charcoal">{idea.title}</h3>
                        <p className="mt-1 text-sm text-charcoal/80">{idea.angle}</p>
                        {idea.source && (
                          <p className="mt-1 text-sm text-charcoal/70">
                            From the{" "}
                            <Link href={idea.source.href} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                              {idea.source.label}
                            </Link>
                          </p>
                        )}
                      </div>
                      <dl className="flex flex-col gap-1.5 text-sm">
                        {idea.media !== "—" && (
                          <div>
                            <dt className="inline font-medium text-charcoal">Media: </dt>
                            <dd className="inline text-charcoal/80">{idea.media}</dd>
                          </div>
                        )}
                        <div>
                          <dt className="font-medium text-charcoal">Confirm before publishing</dt>
                          <dd className="text-charcoal/80">
                            <ul className="ml-4 list-disc">
                              {idea.needs.map((n) => (
                                <li key={n}>{n}</li>
                              ))}
                            </ul>
                          </dd>
                        </div>
                      </dl>
                      <div className="mt-auto">
                        <IdeaActions ideaKey={idea.key} actionHref={idea.actionHref} actionLabel={idea.actionLabel} allowDismiss={!idea.actionHref} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          );
        })}
        <p className="text-sm text-charcoal/70">
          There&apos;s no public enquiry or visit form yet, so posts can&apos;t link families to one. Ask families to phone or email the centre instead.
        </p>
      </div>
    </MarketingPage>
  );
}
