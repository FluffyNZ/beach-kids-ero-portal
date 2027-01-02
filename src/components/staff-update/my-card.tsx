import Link from "next/link";
import { ChevronRightIcon, MailIcon } from "@/components/icons";
import { dayMonth } from "@/lib/staff-update/words";
import type { Read } from "@/lib/staff-update/data";
import type { MyData } from "@/lib/staff-update/types";

/** "This month at Beach Kids" on My day: the next thing to do, or one quiet line. Any failure just leaves it out. */
export function MyUpdateCard({ r }: { r: Read<MyData> | null }) {
  if (r?.kind !== "ok" || !r.data.linked || (!r.data.editions.length && !r.data.reviews.length)) return null;
  const d = r.data, todo = d.reviews.filter((x) => x.state === "awaiting" || x.state === "overdue"), soon = d.reviews.filter((x) => x.state === "upcoming").sort((a, b) => a.opensOn.localeCompare(b.opensOn)), unread = d.threads.reduce((n, t) => n + t.unread, 0);
  const edition = d.editions[0] ?? null, fresh = edition && edition.month.slice(0, 7) === d.today.slice(0, 7), next = todo[0];
  if (!next && !soon.length && !unread && !fresh) {
    return <Link href="/my/reviews" className="flex min-h-[44px] items-center gap-2 self-start rounded text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" data-my-update="quiet">Staff updates and my reviews <ChevronRightIcon className="h-4 w-4" /></Link>;
  }
  return (
    <section aria-labelledby="my-update-title" className="card flex flex-col gap-3 p-4" data-my-update={next ? "todo" : soon.length ? "soon" : unread ? "reply" : "read"}>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-lilac-100 text-lilac-700"><MailIcon className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><h2 id="my-update-title" className="font-semibold text-charcoal">This month at Beach Kids</h2>{todo.length > 0 && <span className="rounded-full bg-lilac-100 px-2.5 py-0.5 text-xs font-semibold text-lilac-700" data-my-update-count>{todo.length} to sign</span>}</div>
          {next ? <p className="mt-1 text-[15px] text-charcoal">{next.policyTitle}<span className="block text-sm text-charcoal/75">{next.state === "overdue" ? `Was due ${dayMonth(next.dueOn)}. There's still time.` : `Please read and sign by ${dayMonth(next.dueOn)}`}{next.minutes ? ` · about ${next.minutes} min` : ""}</span></p>
            : soon.length ? <p className="mt-1 text-[15px] text-charcoal">{soon[0].policyTitle}<span className="block text-sm text-charcoal/75">Opens {dayMonth(soon[0].opensOn)}. Nothing to do yet.</span></p>
            : <p className="mt-1 text-sm text-charcoal/75">{fresh ? "Nothing to sign." : "You've had a reply."}</p>}
          {unread > 0 && <p className="mt-1 text-sm font-medium text-lilac-700">{unread === 1 ? "You have a private reply" : `You have ${unread} private replies`}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {next ? <Link href={todo.length > 1 ? "/my/reviews" : `/my/reviews/${next.id}`} className="inline-flex min-h-[44px] items-center rounded-xl bg-lilac-700 px-4 text-sm font-semibold text-white hover:bg-lilac-700/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-2" data-my-update-go>{todo.length > 1 ? `View my reviews (${todo.length})` : "View my review"}</Link>
          : unread > 0 ? <Link href="/my/reviews#replies" className="inline-flex min-h-[44px] items-center rounded-xl bg-lilac-100 px-4 text-sm font-semibold text-lilac-700" data-my-update-go>Read the reply</Link> : null}
        {edition && <Link href={`/my/updates/${edition.id}`} className="inline-flex min-h-[44px] items-center gap-1 px-2 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" data-my-update-read>Read the update <ChevronRightIcon className="h-4 w-4" /></Link>}
        <Link href="/my/reviews" className="inline-flex min-h-[44px] items-center px-2 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">My history</Link>
      </div>
    </section>
  );
}
