import { MarketingPage } from "@/components/marketing/marketing-page";
import { ChoosePageForm } from "@/components/marketing/choose-page-form";
import { DisconnectButton, VerifyConnectionsButton } from "@/components/marketing/connection-actions";
import { CentreDatesForm, GoalForm } from "@/components/marketing/settings-forms";
import { Panel } from "@/components/ui/panel";
import {
  getMarketingConnections,
  getMarketingOauthPendingPages,
  getMarketingSchemaSupport,
  getMarketingSettings,
  getPublishingProof,
  getPublishingSetup,
} from "@/lib/data/marketing";
import { nzDayTime } from "@/lib/marketing/format";
import { cn } from "@/lib/utils";

export const metadata = { title: "Marketing settings" };

export const dynamic = "force-dynamic";

function Tick({ ok }: { ok: boolean }) {
  return (
    <span aria-hidden="true" className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold", ok ? "bg-status-readyBg text-status-ready" : "bg-charcoal/[0.06] text-charcoal/60")}>
      {ok ? "✓" : "–"}
    </span>
  );
}

export default async function MarketingSettingsPage({ searchParams }: { searchParams: { pending?: string; error?: string } }) {
  const [connections, settings, proof, schema, pendingPages] = await Promise.all([
    getMarketingConnections(),
    getMarketingSettings(),
    getPublishingProof(),
    getMarketingSchemaSupport(),
    searchParams.pending ? getMarketingOauthPendingPages(searchParams.pending) : Promise.resolve(null),
  ]);
  const setup = getPublishingSetup();
  const setupItems = [
    { ok: setup.metaAppId && setup.metaAppSecret, label: "Meta app details", detail: "META_APP_ID and META_APP_SECRET, from the Beach Kids Meta developer app." },
    { ok: setup.siteUrl, label: "Site address", detail: "NEXT_PUBLIC_SITE_URL — Earlydesk's own web address, used for the Meta sign-in return link." },
    { ok: setup.tokenKey, label: "Token encryption key", detail: "MARKETING_TOKEN_ENCRYPTION_KEY — keeps the Facebook/Instagram login encrypted." },
    { ok: setup.cronSecret, label: "Publishing job secret", detail: "CRON_SECRET — lets Vercel run the daily publishing job." },
  ];

  const rows = (["facebook_page", "instagram_business"] as const).map((platform) => ({
    platform,
    name: platform === "facebook_page" ? "Facebook Page" : "Instagram",
    c: connections.find((x) => x.platform === platform),
    proof: proof[platform === "facebook_page" ? "facebook" : "instagram"],
  }));
  const anyConnected = rows.some((r) => r.c && r.c.status !== "disconnected");

  return (
    <MarketingPage title="Marketing settings" description="Accounts, publishing setup, posting goal and confirmed centre dates." showSettings={false}>
      {searchParams.error && (
        <p role="alert" className="rounded-2xl bg-status-actionBg px-5 py-3 text-sm text-charcoal">
          <span className="font-medium">Couldn&apos;t connect.</span> {searchParams.error}
        </p>
      )}
      {searchParams.pending &&
        (pendingPages ? (
          <ChoosePageForm state={searchParams.pending} pages={pendingPages} />
        ) : (
          <p className="rounded-2xl bg-status-attentionBg px-5 py-3 text-sm text-charcoal">That sign-in has expired. Choose Connect again to start over.</p>
        ))}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <Panel id="accounts" title="Accounts" description="Posts go out as these accounts." className="lg:col-span-2" bodyClassName="">
          <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
            {rows.map(({ platform, name, c, proof: pr }) => {
              const status = c?.status ?? "disconnected";
              return (
                <li key={platform} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-sm font-medium text-charcoal">
                      <span aria-hidden="true" className={cn("h-2 w-2 rounded-full", status === "connected" ? "bg-status-ready" : status === "disconnected" ? "bg-charcoal/30" : "bg-status-action")} />
                      {name}
                      <span className="font-normal text-charcoal/80">
                        {status === "connected" ? c?.externalAccountName ?? "Connected" : status === "expired" ? "Connection expired" : status === "error" ? "Connection problem" : "Not connected"}
                      </span>
                    </p>
                    <p className="mt-1 text-sm text-charcoal/70">
                      {status === "connected"
                        ? `${c?.lastVerifiedAt ? `Login checked ${nzDayTime(c.lastVerifiedAt)}. ` : ""}${pr.lastPublishedAt ? `Last confirmed post ${nzDayTime(pr.lastPublishedAt)}.` : "No post has been confirmed yet, so publishing isn't proven."}`
                        : status === "disconnected"
                          ? platform === "instagram_business"
                            ? "Connects with the Facebook Page when the Page has a linked Instagram professional account."
                            : "Drafts can still be prepared while this isn't connected."
                          : c?.lastError ?? "Reconnect to keep publishing."}
                    </p>
                  </div>
                  {c && status !== "disconnected" && <DisconnectButton platform={platform} name={name} />}
                </li>
              );
            })}
          </ul>
          <div className="flex flex-col gap-3 border-t border-charcoal/10 px-5 py-4 sm:flex-row sm:items-start">
            <a href="/api/marketing/meta/connect" className="btn-primary self-start">
              {anyConnected ? "Reconnect with Meta" : "Connect with Meta"}
            </a>
            {anyConnected && <VerifyConnectionsButton />}
          </div>
          <p className="border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal/70">
            You sign in with the Facebook account that manages the Beach Kids Page. Instagram comes through that Page — there&apos;s no separate Instagram sign-in. A connected account isn&apos;t proof that publishing works; the first confirmed post is.
          </p>
        </Panel>

        <Panel title="Publishing setup" description="Server settings in Vercel. Only whether each exists is shown." bodyClassName="px-5 pb-5">
          <ul className="flex flex-col gap-3">
            {setupItems.map((s) => (
              <li key={s.label} className="flex gap-3">
                <Tick ok={s.ok} />
                <span className="text-sm">
                  <span className="block font-medium text-charcoal">
                    {s.label} {s.ok ? "" : <span className="font-normal text-charcoal/70">— not set</span>}
                  </span>
                  <span className="block text-charcoal/70">{s.detail}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-4 rounded-xl bg-canvas px-3.5 py-3 text-sm text-charcoal/80">
            <p className="font-medium text-charcoal">When scheduled posts go out</p>
            <p className="mt-1">
              Vercel runs Earlydesk&apos;s publishing job once a day, some time between 9:00 and 10:00am (8:00–9:00am outside daylight saving). Posts scheduled for later in the day go out the next morning. More frequent publishing needs a Vercel Pro plan and a change to vercel.json.
            </p>
          </div>
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel id="goal" title="Posting goal" description="Counts confirmed posts. A post to both accounts counts once." bodyClassName="">
            <GoalForm settings={settings} />
          </Panel>
          <Panel id="centre-dates" title="Christmas break" description="Confirmed dates that Ideas and the Planner can use." bodyClassName="">
            <CentreDatesForm settings={settings} />
          </Panel>
        </div>

        {(!schema.titles || !schema.enquirySource) && (
          <Panel title="Database update waiting" className="lg:col-span-2" bodyClassName="px-5 pb-5">
            <p className="text-sm text-charcoal/80">
              Internal post titles and the enquiry &ldquo;How did you hear about us?&rdquo; answer need migration 0066 (supabase/migrations/0066_marketing_titles_enquiry_source.sql). Until it&apos;s run in Supabase, everything else works and those two fields are skipped.
            </p>
          </Panel>
        )}
      </div>
    </MarketingPage>
  );
}
