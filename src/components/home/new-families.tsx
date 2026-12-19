import Link from "next/link";
import { Panel } from "@/components/ui/panel";
import { StatusPill, type PillTone } from "@/components/ui/status-pill";
import type { NewFamilyRow, WelcomeWorkStatus } from "@/lib/onboarding/new-families";

export const WELCOME_TONE: Record<WelcomeWorkStatus, PillTone> = { pending: "attention", draft: "neutral", missing: "action", partly_sent: "action", sent: "ready" };

const VISIBLE = 5;

/** Home → New families: families who need a welcome email, a draft to
 * finish, or a delivery to look at. One line each, with one button. Shown
 * only when there is something to do; nothing here sends anything. */
export function NewFamilies({ rows }: { rows: NewFamilyRow[] }) {
  if (rows.length === 0) return null;
  const shown = rows.slice(0, VISIBLE);
  return (
    <Panel id="new-families" title="New families" count={rows.length} action={{ label: "View all", href: "/children/welcome" }} bodyClassName="">
      <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10" data-new-families>
        {shown.map((r) => (
          <li key={r.key} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6" data-new-family={r.key} data-new-family-status={r.status}>
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.9375rem] font-medium leading-snug text-charcoal">
                <span>{r.title}</span>
                <StatusPill tone={WELCOME_TONE[r.status]}>{r.statusLabel}</StatusPill>
              </p>
              <p className="mt-0.5 text-sm text-charcoal/70">{r.missing ? `${r.detail ? `${r.detail} · ` : ""}${r.missing}` : r.detail}</p>
            </div>
            <Link href={r.href} className="btn-secondary shrink-0 self-start px-3.5 py-2 text-sm sm:self-center" data-new-family-action>
              {r.actionLabel}
            </Link>
          </li>
        ))}
      </ul>
      {rows.length > VISIBLE && (
        <p className="border-t border-charcoal/10 px-5 py-2.5 text-sm text-charcoal/70">
          {rows.length - VISIBLE} more. <Link href="/children/welcome" className="font-medium text-lilac-700 hover:underline">View all</Link>
        </p>
      )}
    </Panel>
  );
}
