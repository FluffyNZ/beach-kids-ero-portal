import Link from "next/link";
import { getFamilyAccessCheck } from "@/lib/data/family-access";
import { PageHeader } from "@/components/ui/page-header";
import { PermissionPill } from "@/components/children/record/permissions-section";
import { FAMILY_APP_PURPOSES, shortFor } from "@/lib/children/records";
import { issueText, type FamilyCheckRow } from "@/lib/children/family-access";
import { cn } from "@/lib/utils";

export const metadata = { title: "Family access check" };

export const dynamic = "force-dynamic";

// Stage A of the whānau access plan: a read-only check of the records
// parent access will depend on. Nobody is invited and nothing is shared
// from here — the family app isn't switched on.
export default async function FamilyAccessPage({ searchParams }: { searchParams: { show?: string } }) {
  const res = await getFamilyAccessCheck();
  const showAll = searchParams.show === "all";
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <Link href="/children" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
        ← Children
      </Link>
      <PageHeader
        title="Family access check"
        description="What each enrolled child's record still needs before their whānau could be invited to the family app. The app isn't switched on: nothing here invites anyone or shares anything."
      />
      {!res.ok ? (
        <p className="card px-5 py-4 text-sm text-charcoal">Couldn&apos;t load the check: {res.error}</p>
      ) : (
        <>
          {res.needsUpdate && (
            <p className="rounded-xl bg-status-attentionBg px-4 py-3 text-sm text-charcoal" data-needs-update>
              The family app permissions and the information question need database update 0127. Until then, permissions show as Not recorded.
            </p>
          )}
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-family-summary>
            <Stat label="Ready" value={`${res.summary.ready} of ${res.summary.total}`} tone={res.summary.ready === res.summary.total ? "ok" : "plain"} id="ready" />
            <Stat label="No parent or guardian marked" value={res.summary.noGuardian} tone={res.summary.noGuardian ? "attention" : "plain"} id="no-guardian" />
            <Stat label="Guardian without an email" value={res.summary.guardianNoEmail} tone={res.summary.guardianNoEmail ? "attention" : "plain"} id="no-email" />
            <Stat
              label="Restrictions to check"
              value={res.summary.informationToAnswer + res.summary.onEmailList}
              tone={res.summary.informationToAnswer + res.summary.onEmailList ? "action" : "plain"}
              id="restrictions"
            />
          </dl>
          <p className="text-sm text-charcoal/80" data-answered>
            Family app permissions answered:{" "}
            {FAMILY_APP_PURPOSES.map((p, i) => (
              <span key={p}>
                {i > 0 && " · "}
                {shortFor(p)} {res.summary.answered[p]} of {res.summary.total}
              </span>
            ))}
            . Not recorded counts as no.
          </p>

          <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Show">
            <Link href="/children/family-access" className={cn("rounded-full px-3 py-1.5 font-medium", !showAll ? "bg-charcoal text-white" : "bg-charcoal/[0.06] text-charcoal")} aria-current={!showAll ? "page" : undefined}>
              Needs attention ({res.summary.total - res.summary.ready})
            </Link>
            <Link href="/children/family-access?show=all" className={cn("rounded-full px-3 py-1.5 font-medium", showAll ? "bg-charcoal text-white" : "bg-charcoal/[0.06] text-charcoal")} aria-current={showAll ? "page" : undefined}>
              All children ({res.summary.total})
            </Link>
          </div>

          <FamilyList rows={showAll ? res.rows : res.rows.filter((r) => r.issues.length > 0)} showAll={showAll} />
        </>
      )}
    </div>
  );
}

function Stat({ label, value, tone, id }: { label: string; value: string | number; tone: "ok" | "attention" | "action" | "plain"; id: string }) {
  return (
    <div className={cn("rounded-2xl px-4 py-3", tone === "ok" ? "bg-status-readyBg" : tone === "attention" ? "bg-status-attentionBg" : tone === "action" ? "bg-status-actionBg" : "bg-white ring-1 ring-charcoal/10")} data-stat={id}>
      <dt className="text-xs font-medium text-charcoal/75">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold text-charcoal">{value}</dd>
    </div>
  );
}

function FamilyList({ rows, showAll }: { rows: FamilyCheckRow[]; showAll: boolean }) {
  if (rows.length === 0) {
    return <p className="rounded-2xl bg-status-readyBg px-4 py-3 text-sm text-charcoal">{showAll ? "No enrolled children." : "Nothing needs attention."}</p>;
  }
  return (
    <ul className="flex flex-col gap-3" aria-label="Children" data-family-list>
      {rows.map((r) => (
        <li key={r.id} className="card flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-start lg:gap-6" data-family-child={r.name} data-issues={r.issues.length}>
          <div className="min-w-0 lg:w-56 lg:shrink-0">
            <Link href={`/children/${r.id}/record`} className="text-base font-semibold text-charcoal underline-offset-4 hover:underline">
              {r.name}
            </Link>
            <p className="text-xs text-charcoal/70">{r.room ?? "No room set"}</p>
          </div>
          <div className="min-w-0 flex-1 text-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-charcoal/60">Parents and guardians</p>
            {r.guardians.length === 0 ? (
              <p className="text-charcoal/70">None marked</p>
            ) : (
              <ul data-guardians>
                {r.guardians.map((g, i) => (
                  <li key={i} className="text-charcoal">
                    <span className="font-medium">{g.name}</span>
                    {g.relationship && <span className="text-charcoal/70"> · {g.relationship}</span>}
                    {!g.hasEmail && <span className="ml-1.5 rounded-full bg-status-attentionBg px-2 py-0.5 text-xs font-medium">no email</span>}
                  </li>
                ))}
              </ul>
            )}
            {r.issues.length > 0 && (
              <ul className="mt-2 flex flex-col gap-1" aria-label={`What ${r.name}'s record needs`} data-family-issues>
                {r.issues.map((i, n) => {
                  const t = issueText(i);
                  return (
                    <li key={n} data-issue={i.kind}>
                      <Link href={`/children/${r.id}/record#${t.section}`} className={cn("inline-flex rounded-lg px-2 py-1 text-sm font-medium underline-offset-4 hover:underline", i.kind === "restricted_on_email_list" || i.kind === "information_unanswered" || i.kind === "legacy_no_access" ? "bg-status-actionBg text-charcoal" : "bg-status-attentionBg text-charcoal")}>
                        {t.text}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <dl className="grid grid-cols-3 gap-2 text-xs lg:w-80 lg:shrink-0" data-family-permissions>
            {FAMILY_APP_PURPOSES.map((p) => (
              <div key={p} className="flex flex-col gap-1" data-permission={p} data-state={r.permissions[p]}>
                <dt className="font-medium text-charcoal/75">{shortFor(p)}</dt>
                <dd>
                  <PermissionPill state={r.permissions[p]} />
                </dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ul>
  );
}
