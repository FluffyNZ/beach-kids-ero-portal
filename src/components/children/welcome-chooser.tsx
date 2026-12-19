"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { StatusPill, type PillTone } from "@/components/ui/status-pill";
import { dayMonth, searchWelcomeChoices, type NewFamilyRow, type WelcomeChoice, type WelcomeWorkStatus } from "@/lib/onboarding/new-families";

const TONE: Record<WelcomeWorkStatus, PillTone> = { pending: "attention", draft: "neutral", missing: "action", partly_sent: "action", sent: "ready" };
const box = "rounded-2xl border border-charcoal/10 bg-white";

function Row({ r }: { r: NewFamilyRow }) {
  return (
    <li className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6" data-welcome-work={r.key} data-welcome-work-status={r.status}>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.9375rem] font-medium text-charcoal"><span>{r.title}</span><StatusPill tone={TONE[r.status]}>{r.statusLabel}</StatusPill></p>
        <p className="mt-0.5 text-sm text-charcoal/70">{r.missing ? `${r.detail ? `${r.detail} · ` : ""}${r.missing}` : r.detail}</p>
      </div>
      <Link href={r.href} className="btn-secondary shrink-0 self-start px-3.5 py-2 text-sm sm:self-center">{r.actionLabel}</Link>
    </li>
  );
}

/** Children → Welcome email, with no family chosen yet: what's waiting, then
 * a search across every current family by a parent, caregiver or child's
 * name. Choosing one opens the personalised preparation screen. */
export function WelcomeChooser({ attention, recent, choices, today }: { attention: NewFamilyRow[]; recent: NewFamilyRow[]; choices: WelcomeChoice[]; today: string }) {
  const [q, setQ] = useState("");
  const found = useMemo(() => searchWelcomeChoices(choices, q), [choices, q]);
  const typed = q.trim().length > 0;
  return (
    <div className="flex flex-col gap-5" data-welcome-chooser>
      <section className={box}>
        <div className="px-5 pb-3 pt-4">
          <label htmlFor="welcome-search" className="text-sm font-semibold text-charcoal">Find a family</label>
          <p className="text-sm text-charcoal/70">Search by a parent, caregiver or child&apos;s name. Their welcome is prepared from their own records.</p>
          <input id="welcome-search" type="search" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Start typing a name" className="mt-2 w-full rounded-xl border border-charcoal/15 px-3 py-2.5 text-sm" data-welcome-search />
        </div>
        {typed && (
          <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10" data-welcome-results>
            {found.length === 0 && <li className="px-5 py-3 text-sm text-charcoal/70" data-welcome-no-results>No current family matches “{q.trim()}”. Check the spelling, or open the child from Children.</li>}
            {found.slice(0, 12).map((c) => (
              <li key={c.familyId} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6" data-welcome-choice={c.familyId}>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.9375rem] font-medium text-charcoal">
                    <span>{c.children.map((k) => k.name).join(", ")}</span>
                    {c.status && c.statusLabel && <StatusPill tone={TONE[c.status]}>{c.statusLabel}</StatusPill>}
                  </p>
                  <p className="mt-0.5 text-sm text-charcoal/70">
                    {c.people.join(", ")}
                    {c.children.length === 1 && c.children[0].startDate ? ` · ${c.children[0].startDate > today ? "Starts" : "Started"} ${dayMonth(c.children[0].startDate, c.children[0].startDate.slice(0, 4) !== today.slice(0, 4))}` : ""}
                  </p>
                </div>
                <Link href={c.href} className="btn-primary shrink-0 self-start px-3.5 py-2 text-sm sm:self-center" data-welcome-choice-go>{c.actionLabel}</Link>
              </li>
            ))}
            {found.length > 12 && <li className="px-5 py-2.5 text-sm text-charcoal/70">{found.length - 12} more. Keep typing to narrow it down.</li>}
          </ul>
        )}
      </section>

      <section className={box} data-welcome-waiting>
        <h2 className="px-5 pb-3 pt-4 text-sm font-semibold text-charcoal">Waiting on you</h2>
        {attention.length === 0 ? (
          <p className="border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal/70" data-welcome-nothing-waiting>No new family is waiting for a welcome email.</p>
        ) : (
          <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">{attention.map((r) => <Row key={r.key} r={r} />)}</ul>
        )}
      </section>

      {recent.length > 0 && (
        <section className={box} data-welcome-recent>
          <h2 className="px-5 pb-3 pt-4 text-sm font-semibold text-charcoal">Sent in the last 30 days</h2>
          <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">{recent.map((r) => <Row key={r.key} r={r} />)}</ul>
        </section>
      )}
      <p className="text-xs text-charcoal/60">Nothing is sent from this page. A welcome only goes when you approve it.</p>
    </div>
  );
}
