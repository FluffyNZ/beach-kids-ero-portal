import Link from "next/link";
import { ALLERGY_STATUS_LABEL, INSTRUCTIONS_SOURCE_LABEL, RESTRICTION_KIND_LABEL, answerLabel, answerOf, permissionFlag, restrictionActive, shortFor, type ToConfirm } from "@/lib/children/records";
import type { ChildRecord } from "@/lib/data/child-records";
import { cn } from "@/lib/utils";

// The three things staff most need on a phone — allergies, who can collect,
// permissions — as compact cards at the top of a child's profile. Nothing
// private (background notes, documents) is shown here.

function Card({ id, title, href, tone = "plain", children }: { id: string; title: string; href: string; tone?: "plain" | "alert"; children: React.ReactNode }) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn("flex flex-col rounded-2xl border bg-white", tone === "alert" ? "border-2 border-status-action" : "border-charcoal/10")}
    >
      <header className="flex items-center justify-between gap-2 px-4 pb-2 pt-3">
        <h2 id={`${id}-title`} className="text-base font-semibold text-charcoal">
          {title}
        </h2>
        <Link href={href} className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
          Update
        </Link>
      </header>
      <div className="flex-1 px-4 pb-3.5">{children}</div>
    </section>
  );
}

export function ChildQuickCards({ record, recordHref }: { record: ChildRecord; recordHref: string }) {
  const { child, allergies, pickup, restrictions, permissions, today } = record;
  const cleared = pickup.filter((p) => p.cleared);
  const conflicts = pickup.filter((p) => p.conflict);
  const live = restrictions.filter((r) => restrictionActive(r, today));
  const legacy = pickup.filter((p) => p.contact.forbidden_access && !p.restriction);
  const first = (child.preferred_name || child.full_name).trim().split(/\s+/)[0];

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-3" data-quick-cards>
      {/* Allergies */}
      <Card id="quick-allergies" title="Allergies" href={`${recordHref}#health`} tone={child.allergy_status === "recorded" ? "alert" : "plain"}>
        {child.allergy_status === "recorded" ? (
          <div className="flex flex-col gap-2" data-allergy-alert>
            {allergies.map((a) => (
              <details key={a.id} className="group rounded-xl bg-status-actionBg px-3 py-2" open={allergies.length === 1}>
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-charcoal">
                  <span>
                    <span aria-hidden="true" className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-status-action text-xs text-white">!</span>
                    {a.allergen}
                  </span>
                  <span className="text-xs font-medium text-charcoal/70 group-open:hidden">Open</span>
                </summary>
                <dl className="mt-1.5 flex flex-col gap-1 text-sm text-charcoal">
                  <div>
                    <dt className="inline font-medium">Reaction: </dt>
                    <dd className="inline">{a.known_reaction || "not recorded"}</dd>
                  </div>
                  <div>
                    <dt className="inline font-medium">What to do: </dt>
                    <dd className="inline whitespace-pre-wrap">{a.instructions || "not recorded"}</dd>
                    {a.instructions_source && <dd className="text-xs text-charcoal/70">{INSTRUCTIONS_SOURCE_LABEL[a.instructions_source]}</dd>}
                  </div>
                  <div>
                    <dt className="inline font-medium">Care plan: </dt>
                    <dd className="inline">{a.plan_location || "not recorded"}</dd>
                  </div>
                  <div>
                    <dt className="inline font-medium">Medication: </dt>
                    <dd className="inline">{a.medication_location || "not recorded"}</dd>
                  </div>
                </dl>
              </details>
            ))}
          </div>
        ) : (
          <p className={cn("text-sm", child.allergy_status === "not_confirmed" ? "font-medium text-status-action" : "text-charcoal")} data-allergy-status>
            {ALLERGY_STATUS_LABEL[child.allergy_status]}
          </p>
        )}
        {child.dietary_preferences && <p className="mt-2 text-xs text-charcoal/70">Dietary: {child.dietary_preferences}</p>}
      </Card>

      {/* Who can collect */}
      <Card id="quick-collect" title="Who can collect" href={`${recordHref}#contacts`} tone={live.length || conflicts.length || legacy.length ? "alert" : "plain"}>
        {(live.length > 0 || legacy.length > 0) && (
          <ul className="mb-2 flex flex-col gap-1.5" aria-label="Do not release" data-do-not-release>
            {live.map((r) => (
              <li key={r.id} className="rounded-xl bg-status-actionBg px-3 py-2 text-sm text-charcoal">
                <p className="font-semibold">
                  {r.person_name} — {RESTRICTION_KIND_LABEL[r.kind]}
                </p>
                <p>{r.staff_instructions}</p>
              </li>
            ))}
            {legacy.map((p) => (
              <li key={p.contact.id} className="rounded-xl bg-status-actionBg px-3 py-2 text-sm text-charcoal">
                <p className="font-semibold">{p.contact.full_name} — no access</p>
                <p>Do not release {first}. Check with the office.</p>
              </li>
            ))}
          </ul>
        )}
        {conflicts.length > 0 && (
          <p className="mb-2 text-xs font-semibold text-status-action" data-conflict>
            Conflict: {conflicts.map((p) => p.contact.full_name).join(", ")} {conflicts.length === 1 ? "is" : "are"} marked “authorised to collect” but restricted — not cleared.
          </p>
        )}
        {cleared.length === 0 ? (
          <p className="text-sm font-medium text-status-action">Nobody is cleared to collect {first} yet.</p>
        ) : (
          <ul className="flex flex-col gap-1" aria-label="Cleared to collect" data-cleared>
            {cleared.map((p) => (
              <li key={p.contact.id} className="text-sm text-charcoal">
                <span className="font-medium">{p.contact.full_name}</span>
                {p.contact.relationship && <span className="text-charcoal/70"> · {p.contact.relationship}</span>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Permissions */}
      <Card id="quick-permissions" title="Permissions" href={`${recordHref}#permissions`}>
        {permissions.some((p) => permissionFlag(p.purpose.key, p.state)) && (
          <ul className="mb-2 flex flex-wrap gap-1.5" aria-label="Permissions declined" data-permission-flags>
            {permissions
              .map((p) => permissionFlag(p.purpose.key, p.state))
              .filter(Boolean)
              .map((f) => (
                <li key={f} className="rounded-full bg-status-action px-2.5 py-1 text-xs font-semibold text-white">
                  {f}
                </li>
              ))}
          </ul>
        )}
        <ul className="flex flex-col gap-1" data-permissions-summary>
          {permissions.map((p) => {
            const a = answerOf(p.state);
            return (
              <li key={p.purpose.key} className="flex items-center justify-between gap-2 text-sm" data-permission-summary={p.purpose.key} data-state={p.state}>
                <span className="min-w-0 truncate text-charcoal">{shortFor(p.purpose.key)}</span>
                <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold", a === "yes" ? "bg-status-readyBg text-charcoal" : a === "no" ? "bg-status-action text-white" : "bg-charcoal/[0.06] text-charcoal")}>
                  {answerLabel(p.state)}
                </span>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}

export function ToConfirmPanel({ items, recordHref, compact = false }: { items: ToConfirm[]; recordHref: string; compact?: boolean }) {
  if (items.length === 0) {
    return (
      <p className="rounded-2xl bg-status-readyBg px-4 py-3 text-sm text-charcoal" data-to-confirm="0">
        Enrolment record complete — nothing left to confirm.
      </p>
    );
  }
  return (
    <section aria-label="Still to confirm" className="rounded-2xl border border-status-attention/40 bg-status-attentionBg/50 px-4 py-3" data-to-confirm={items.length}>
      <p className="text-sm font-semibold text-charcoal">
        Still to confirm ({items.length})
        {compact && (
          <Link href={recordHref} className="ml-2 font-medium text-lilac-700 underline-offset-4 hover:underline">
            Continue the enrolment record
          </Link>
        )}
      </p>
      <ul className="mt-1 grid grid-cols-1 gap-x-6 gap-y-0.5 text-sm text-charcoal sm:grid-cols-2">
        {(compact ? items.slice(0, 6) : items).map((i) => (
          <li key={i.key}>
            <Link href={`${recordHref}#${i.section}`} className="underline-offset-4 hover:underline">
              {i.text}
            </Link>
          </li>
        ))}
        {compact && items.length > 6 && <li className="text-charcoal/70">and {items.length - 6} more</li>}
      </ul>
    </section>
  );
}
