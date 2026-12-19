import Link from "next/link";
import { Panel } from "@/components/ui/panel";
import { StatusPill } from "@/components/ui/status-pill";
import { STATUS_LABEL, shortDate, timesWords } from "@/lib/settling/plan";
import type { ChangedPlan, DayVisit } from "@/lib/data/settling";

/** Home → Settling visits: today's visits (from each child's Settling-in
 * Plan) and any plan whose visits changed after the family's welcome email.
 * Shown only when there is something; manager and admin logins only.
 * Visits are not bookings: they never count towards fees or invoices. */
export function SettlingVisitsCard({ visits, changed }: { visits: DayVisit[]; changed: ChangedPlan[] }) {
  if (!visits.length && !changed.length) return null;
  return (
    <Panel id="settling-visits" title="Settling visits today" count={visits.length || undefined} bodyClassName="">
      {visits.length === 0 ? (
        <p className="border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal/70" data-settling-today-none>No settling visits today.</p>
      ) : (
        <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10" data-settling-today>
          {visits.map((v) => (
            <li key={v.id} className="flex flex-col gap-1 px-5 py-3" data-settling-today-visit={v.childId}>
              <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.9375rem] font-medium leading-snug text-charcoal">
                <span>{v.childName}</span>
                <span className="text-sm font-normal text-charcoal/70">{timesWords(v.start, v.end) || "Times not set"}{v.roomName ? ` · ${v.roomName}` : ""}</span>
                {v.status !== "planned" && <StatusPill tone={v.status === "attended" ? "ready" : "neutral"}>{STATUS_LABEL[v.status]}</StatusPill>}
              </p>
              {v.parentNote && <p className="text-sm text-charcoal/80">{v.parentNote}</p>}
              {v.teacherNote && <p className="text-sm text-charcoal/80"><span className="font-medium">For teachers:</span> {v.teacherNote}</p>}
              <Link href={`/children/${v.childId}?tab=bookings#settling-plan`} className="self-start text-sm font-medium text-lilac-700 hover:underline">Open plan</Link>
            </li>
          ))}
        </ul>
      )}
      {changed.length > 0 && (
        <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10 bg-status-attentionBg" data-settling-changed-list>
          {changed.map((c) => (
            <li key={c.childId} className="flex flex-col gap-1 px-5 py-3 text-sm text-charcoal" data-settling-changed={c.childId}>
              <p>{c.childName}&apos;s visits have changed since the welcome email on {shortDate(c.sentOn)}. The family may need an updated schedule. Nothing is sent automatically.</p>
              <span className="flex flex-wrap gap-x-4">
                <Link href={`/children/welcome?child=${c.childId}&update=1`} className="font-medium text-lilac-700 hover:underline" data-settling-prepare-update>Prepare updated visit email</Link>
                <Link href={`/children/${c.childId}?tab=bookings#settling-plan`} className="font-medium text-lilac-700 hover:underline">Open plan</Link>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
