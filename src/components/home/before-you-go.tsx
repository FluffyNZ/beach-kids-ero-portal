import { Panel } from "@/components/ui/panel";
import { AttentionRow, sentenceList } from "@/components/home/attention-list";
import type { EndOfDay } from "@/lib/data/home-desk";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Wednesday 16 Dec" (by hand: Intl's en-NZ adds a comma in some runtimes). */
function dayName(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]}`;
}

/** From 3pm: what's unfinished today, and what's already known about the next day. */
export function BeforeYouGo({ data }: { data: EndOfDay }) {
  const t = data.tomorrow;
  const next = t
    ? t.closedReason
      ? `${dayName(t.date)}: ${t.closedReason}.`
      : `${dayName(t.date)}: ${[
          t.childrenExpected === null ? "bookings couldn't be read" : `${t.childrenExpected} ${t.childrenExpected === 1 ? "child" : "children"} booked`,
          t.staffRostered === null ? null : `${t.staffRostered} ${t.staffRostered === 1 ? "adult" : "adults"} rostered`,
          t.away && t.away.length ? `away: ${sentenceList(t.away)}` : null,
        ]
          .filter(Boolean)
          .join(" · ")}.`
    : null;
  return (
    <Panel id="before-you-go" title="Before you go" description="What's unfinished today, and the next day." count={data.items.length || undefined} className="scroll-mt-6">
      {data.items.length > 0 ? (
        <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
          {data.items.map((item) => (
            <AttentionRow key={item.id} item={item} kind="eod" />
          ))}
        </ul>
      ) : (
        <p data-eod-empty className="border-t border-charcoal/10 px-5 py-3 text-sm font-medium text-charcoal">
          Nothing left for today.
        </p>
      )}
      {next && (
        <p data-eod-next className="border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal">
          {next}
        </p>
      )}
      {data.failed.length > 0 && (
        <p role="alert" data-eod-failed className="border-t border-charcoal/10 bg-status-actionBg px-5 py-3 text-sm text-charcoal">
          Couldn&apos;t check {sentenceList(data.failed)}. Refresh the page to try again.
        </p>
      )}
      {data.clear.length > 0 && (
        <p data-eod-clear className="rounded-b-2xl border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal/70">
          Done: {sentenceList(data.clear)}.
        </p>
      )}
    </Panel>
  );
}
