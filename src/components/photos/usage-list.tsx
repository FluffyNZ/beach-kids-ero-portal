// Photos (stage 4): where a photo (or a child's photos) has been used, and
// anything affected by a permission that's since been withdrawn or declined.
import Link from "next/link";
import { PERMISSION_USE_LABEL, USE_KIND_LABEL, USE_STATUS_LABEL, type PhotoUsage } from "@/lib/photos/uses";
import { cn } from "@/lib/utils";

export type UsageItem = PhotoUsage & { usedByName: string | null; createdByName: string | null; thumbUrl?: string | null };

const when = (iso: string) => new Date(iso).toLocaleDateString("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "Pacific/Auckland" });

export function UsageList({ items, empty = "Not used anywhere yet.", showThumbs = false, notReady = false }: { items: UsageItem[] | null; empty?: string; showThumbs?: boolean; notReady?: boolean }) {
  if (notReady || items === null) return <p className="text-sm text-charcoal/70" data-usage-not-ready>Where photos are used is recorded once the latest database update (migration 0126) is run.</p>;
  if (!items.length) return <p className="text-sm text-charcoal/70" data-usage-empty>{empty}</p>;
  return (
    <ul className="flex flex-col gap-2" data-usage-list>
      {items.map((u) => {
        const final = u.status === "sent" || u.status === "published";
        const who = final ? u.usedByName : u.createdByName;
        const date = final && u.usedAt ? u.usedAt : u.createdAt;
        return (
          <li key={u.id} className={cn("flex gap-3 rounded-xl border px-3 py-2.5 text-sm", u.concerns.length ? "border-status-action/50 bg-status-actionBg/50" : "border-charcoal/10 bg-white")} data-usage={u.kind} data-usage-status={u.status} data-usage-concern={u.concerns.length ? "yes" : "no"}>
            {showThumbs && u.thumbUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={u.thumbUrl} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
            )}
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium text-charcoal">{USE_KIND_LABEL[u.kind]}</span>
                <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", final ? "bg-status-readyBg text-status-ready" : u.status === "failed" ? "bg-status-actionBg text-status-action" : "bg-sand-100 text-charcoal/80")}>{USE_STATUS_LABEL[u.status]}</span>
                {u.permissionUse && <span className="text-xs text-charcoal/60">Checked for {PERMISSION_USE_LABEL[u.permissionUse] ?? u.permissionUse}</span>}
              </p>
              {u.label && (
                <p className="truncate text-charcoal">
                  {u.link ? (
                    <Link href={u.link} className="underline underline-offset-2 hover:text-lilac-700">
                      {u.label}
                    </Link>
                  ) : (
                    u.label
                  )}
                </p>
              )}
              <p className="text-xs text-charcoal/70">
                {[u.audience, `${final ? (u.status === "sent" ? "Sent" : "Published") : "Added"} ${when(date)}${who ? ` by ${who}` : ""}`].filter(Boolean).join(" · ")}
              </p>
              {u.concerns.length > 0 && (
                <p className="mt-1 text-xs font-medium text-status-action" data-usage-concerns>
                  Permission changed: {u.concerns.map((c) => `${c.name} (${c.why.toLowerCase()})`).join(", ")}
                  {final ? ". Already gone out: contact the family if needed, and don't reuse it." : ". It can't be sent or published like this."}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
