import Link from "next/link";
import { cn } from "@/lib/utils";
import { nzDay, nzDateOfInstant } from "@/lib/marketing/format";
import type { MarketingConnection, MarketingPlatform } from "@/lib/types";
import type { PublishingProof } from "@/lib/data/marketing";

/** Compact account readiness: the real account each destination posts as,
 * and whether publishing has ever been confirmed. A connection alone isn't
 * treated as proof that publishing works. */
export function ReadinessStrip({
  connections,
  proof,
  setupComplete,
}: {
  connections: MarketingConnection[];
  proof: PublishingProof;
  setupComplete: boolean;
}) {
  const rows = (["facebook", "instagram"] as const).map((p) => {
    const c = connections.find((x) => x.platform === (p === "facebook" ? "facebook_page" : "instagram_business"));
    return { p, c, status: c?.status ?? "disconnected" };
  });
  const needsSetup = rows.some((r) => r.status !== "connected") || !setupComplete;
  const needsReconnect = rows.some((r) => r.status === "expired" || r.status === "error");
  const anyProof = proof.facebook.lastPublishedAt || proof.instagram.lastPublishedAt;

  return (
    <section aria-label="Account readiness" className="flex min-w-0 flex-1 flex-col gap-3 rounded-2xl border border-charcoal/10 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <ul className="flex min-w-0 flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:gap-x-6">
        {rows.map(({ p, c, status }) => (
          <li key={p} className="flex min-w-0 items-center gap-2 text-sm">
            <span
              aria-hidden="true"
              className={cn("h-2 w-2 shrink-0 rounded-full", status === "connected" ? "bg-status-ready" : status === "disconnected" ? "bg-charcoal/30" : "bg-status-action")}
            />
            <span className="font-medium text-charcoal">{p === "facebook" ? "Facebook" : "Instagram"}</span>
            <span className="truncate text-charcoal/80">
              {status === "connected" ? c?.externalAccountName ?? "Connected" : status === "expired" ? "Connection expired" : status === "error" ? "Connection problem" : "Not connected"}
            </span>
            {status === "connected" && <ProofNote platform={p} proof={proof} />}
          </li>
        ))}
      </ul>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
        {!needsSetup && !anyProof && <span className="text-sm text-charcoal/70">No post confirmed yet</span>}
        {needsSetup ? (
          <Link href="/marketing/settings#accounts" className="btn-secondary px-3 py-1.5">
            {needsReconnect ? "Reconnect" : "Set up accounts"}
          </Link>
        ) : (
          <Link href="/marketing/settings#accounts" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
            Accounts
          </Link>
        )}
      </div>
    </section>
  );
}

function ProofNote({ platform, proof }: { platform: MarketingPlatform; proof: PublishingProof }) {
  const at = proof[platform].lastPublishedAt;
  if (!at) return <span className="whitespace-nowrap text-xs text-charcoal/70">· not yet proven</span>;
  return <span className="whitespace-nowrap text-xs text-charcoal/70">· last post {nzDay(nzDateOfInstant(at))}</span>;
}
