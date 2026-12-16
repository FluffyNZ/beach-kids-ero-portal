// Photos (stage 2): permission indicators. Approved, Declined and Not
// recorded look clearly different; "Not set up" means the centre has no
// permission question for that use yet. Nothing missing is shown as approved.
import { LockIcon } from "@/components/icons";
import { PHOTO_USES, USE_STATE_LABEL, VERDICT_LABEL, photoVerdicts, type ChildUses, type PhotoVerdict, type UseCell } from "@/lib/photos/permissions";

const TONE: Record<PhotoVerdict["state"], string> = {
  approved: "bg-status-readyBg text-charcoal ring-status-ready/30",
  declined: "bg-status-actionBg text-status-action ring-status-action/30",
  not_recorded: "bg-status-attentionBg text-charcoal ring-status-attention/30",
  not_set_up: "bg-charcoal/[0.04] text-charcoal/60 ring-charcoal/10",
  not_checked: "bg-status-attentionBg text-charcoal ring-status-attention/30",
  no_children: "bg-charcoal/[0.04] text-charcoal/70 ring-charcoal/10",
};
const MARK: Record<PhotoVerdict["state"], string> = { approved: "✓", declined: "✕", not_recorded: "?", not_set_up: "–", not_checked: "?", no_children: "–" };

export function StatePill({ state, label }: { state: PhotoVerdict["state"]; label?: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${TONE[state]}`} data-state={state}>
      <span aria-hidden="true">{MARK[state]}</span>
      {label ?? VERDICT_LABEL[state]}
    </span>
  );
}

/** For one photo: what it can be used for, given every child tagged in it. */
export function PhotoUsePanel({ noChildren, children }: { noChildren: boolean; children: ChildUses[] }) {
  const verdicts = photoVerdicts({ noChildren, children });
  return (
    <section className="rounded-xl border border-charcoal/10 p-3 text-sm" data-photo-uses>
      <p className="flex items-center gap-1.5 font-semibold text-charcoal">
        <LockIcon className="h-3.5 w-3.5" /> Private to the centre
      </p>
      <p className="mt-0.5 text-xs text-charcoal/60">
        {children.length > 1
          ? `Checked for all ${children.length} children tagged. A use is only approved when every child is.`
          : children.length === 1
            ? "From this child's permission records."
            : noChildren
              ? "Marked as having no children in it. Check it before using it outside the centre."
              : "No children tagged yet, so who's in it hasn't been checked. Don't use it outside the centre."}
      </p>
      <ul className="mt-2 divide-y divide-charcoal/5">
        {verdicts.map((v) => (
          <li key={v.key} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 py-1.5" data-use={v.key} data-use-state={v.state}>
            <span className="text-charcoal">{v.label}</span>
            <StatePill state={v.state} />
            {v.who.length > 0 && (
              <span className="w-full text-xs text-charcoal/60">
                {v.state === "declined" ? "No from " : "Not recorded for "}
                {v.who.join(", ")}
              </span>
            )}
          </li>
        ))}
      </ul>
      {children.some((c) => c.left) && <p className="mt-1 text-xs text-charcoal/60">Includes a child who has left. Their permissions are as they were last recorded.</p>}
    </section>
  );
}

/** For one child: their family's answer for each use. */
export function ChildUseStrip({ uses, name }: { uses: Record<string, UseCell>; name: string }) {
  return (
    <section className="rounded-2xl border border-charcoal/10 bg-white p-4" aria-label={`Photo permissions for ${name}`} data-child-uses>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-charcoal">Photo permissions</h3>
        <p className="text-xs text-charcoal/60">From {name}&apos;s records. Only a recorded Yes counts.</p>
      </div>
      <ul className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
        {PHOTO_USES.map((u) => {
          const cell = uses[u.key];
          return (
            <li key={u.key} className="flex items-center justify-between gap-2 text-sm" data-use={u.key} data-use-state={cell.state}>
              <span className="text-charcoal">{u.label}</span>
              <StatePill state={cell.state} label={cell.withdrawn ? "Withdrawn" : USE_STATE_LABEL[cell.state]} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
