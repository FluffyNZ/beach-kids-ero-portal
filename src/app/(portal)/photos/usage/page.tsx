import Link from "next/link";
import { getUsageOverview } from "@/lib/data/photo-usage";
import { canManagePhotos } from "@/lib/data/photos";
import { UsageList } from "@/components/photos/usage-list";
import { cn } from "@/lib/utils";

export const metadata = { title: "Where photos are used" };
export const dynamic = "force-dynamic";

/** Photos → Where used (stage 4): every email, newsletter, centre notice and
 * marketing post a gallery photo has gone into, and which of them are
 * affected by a permission that's since been withdrawn or declined.
 * Logins that manage photos only. */
export default async function PhotoUsagePage({ searchParams }: { searchParams: { show?: string } }) {
  const allowed = await canManagePhotos();
  const concernsOnly = searchParams.show === "affected";
  const [rows, all] = allowed ? await Promise.all([getUsageOverview({ concernsOnly }), concernsOnly ? null : getUsageOverview({ concernsOnly: true })]) : [[], []];
  const affected = concernsOnly ? rows?.length ?? 0 : all?.length ?? 0;
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <nav aria-label="Breadcrumb" className="text-sm text-charcoal/70">
        <Link href="/photos" className="hover:underline">
          Photos
        </Link>{" "}
        › <span className="font-medium text-charcoal">Where used</span>
      </nav>
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-charcoal">Where photos are used</h1>
        <p className="text-sm text-charcoal/70">Every email, newsletter, centre notice and marketing post that used a photo from Photos: when, by whom and who it went to. Each is checked against the children&apos;s permissions as they are now.</p>
      </div>
      {!allowed ? (
        <p className="card p-5 text-sm text-charcoal/70" data-photos-refused>
          Only logins that manage photos can see this.
        </p>
      ) : (
        <>
          <div className="flex gap-1" role="tablist" aria-label="Show">
            {(
              [
                ["all", "All", null],
                ["affected", "Affected by a permission change", affected],
              ] as const
            ).map(([k, label, n]) => {
              const on = (k === "affected") === concernsOnly;
              return (
                <Link key={k} href={k === "all" ? "/photos/usage" : "/photos/usage?show=affected"} role="tab" aria-selected={on} className={cn("rounded-full px-3 py-1.5 text-sm font-medium", on ? "bg-charcoal text-white" : "bg-white text-charcoal ring-1 ring-charcoal/15")} data-usage-tab={k}>
                  {label}
                  {n ? <span className={cn("ml-1.5 rounded-full px-1.5 text-xs", on ? "bg-white/20" : "bg-status-actionBg text-status-action")}>{n}</span> : null}
                </Link>
              );
            })}
          </div>
          <UsageList items={rows} showThumbs empty={concernsOnly ? "Nothing is affected. Every use still has a yes from each family." : "No photos from Photos have been used yet."} />
        </>
      )}
    </div>
  );
}
