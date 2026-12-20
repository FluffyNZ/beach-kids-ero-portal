import { StatusPill } from "@/components/ui/status-pill";
import { ChevronRightIcon, LockIcon } from "@/components/icons";
import { ProfileTargetButton } from "./profile-nav";
import { ShowMissingButton, UploadButton } from "./documents-workspace";
import { STAFF_DOCUMENT_GROUPS, groupOfCategory } from "@/lib/documents/staff-categories";
import { longDate } from "@/lib/staff-profile/overview";

const card = "rounded-[1.25rem] border border-charcoal/10 bg-white";

/** What's required and not on file, each with its own Upload. */
export function MissingDocumentsCard({ missing }: { missing: { category: string; label: string }[] }) {
  if (missing.length === 0) {
    return (
      <section className={`${card} px-5 py-5 sm:px-6`} data-missing-card>
        <h2 className="text-lg font-semibold text-charcoal">Missing documents</h2>
        <p className="mt-1 text-sm text-charcoal/70">Every required document is on file.</p>
      </section>
    );
  }
  return (
    <section className={card} data-missing-card>
      <div className="flex items-center justify-between px-5 pb-3 pt-5 sm:px-6">
        <h2 className="text-lg font-semibold text-charcoal">{missing.length === 1 ? "Missing document" : "Missing documents"}</h2>
        <span className="rounded-full bg-status-attentionBg px-2 py-0.5 text-xs font-semibold text-charcoal">{missing.length}</span>
      </div>
      <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
        {missing.slice(0, 3).map((m, i) => (
          <li key={m.category} className="flex items-center justify-between gap-3 px-5 py-3.5 sm:px-6" data-missing-item={m.category}>
            <div className="min-w-0">
              <p className="font-semibold text-charcoal">{m.label}</p>
              <p className="text-sm text-charcoal/70">{STAFF_DOCUMENT_GROUPS.find((g) => g.key === groupOfCategory(m.category))?.label}</p>
            </div>
            <UploadButton category={m.category} variant={i === 0 && missing.length === 1 ? "primary" : "secondary"}>
              Upload
            </UploadButton>
          </li>
        ))}
      </ul>
      {missing.length > 3 && (
        <div className="border-t border-charcoal/10 px-5 py-3.5 sm:px-6">
          <ShowMissingButton>Show all {missing.length} missing</ShowMissingButton>
        </div>
      )}
    </section>
  );
}

export type SafetySummary =
  | { kind: "admin"; status: "current" | "due_soon" | "overdue" | "needs_review" | "missing"; checkType: string | null; completedOn: string | null; completedBy: string | null; nextDue: string | null }
  | { kind: "restricted"; recorded: boolean }
  | { kind: "unavailable" };

const SAFETY_PILL: Record<string, { label: string; tone: "ready" | "attention" | "action" | "neutral" }> = {
  current: { label: "Recorded", tone: "ready" },
  due_soon: { label: "Recheck due soon", tone: "attention" },
  overdue: { label: "Overdue", tone: "action" },
  needs_review: { label: "Needs review", tone: "attention" },
  missing: { label: "Not recorded", tone: "action" },
};

/** The safety check at a glance. Admin logins open the full record. */
export function SafetySummaryCard({ s }: { s: SafetySummary }) {
  return (
    <section className={card} data-safety-summary>
      <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-5 sm:px-6">
        <h2 className="text-lg font-semibold text-charcoal">Safety checking</h2>
        {s.kind === "admin" && <StatusPill tone={SAFETY_PILL[s.status].tone}>{SAFETY_PILL[s.status].label}</StatusPill>}
        {s.kind === "restricted" && <StatusPill tone={s.recorded ? "ready" : "neutral"}>{s.recorded ? "Recorded" : "Not recorded"}</StatusPill>}
      </div>
      <div className="px-5 pb-4 sm:px-6">
        {s.kind === "admin" && s.completedOn ? (
          <>
            <p className="font-semibold text-charcoal">{s.checkType ?? "Safety check"}</p>
            <p className="text-sm text-charcoal/70">Completed {longDate(s.completedOn)}</p>
            {s.nextDue && <p className="text-sm text-charcoal/70">Next check {longDate(s.nextDue)}</p>}
          </>
        ) : s.kind === "admin" ? (
          <p className="text-sm text-charcoal/70">No completed safety check is recorded. Uploading a document doesn&apos;t complete a check.</p>
        ) : s.kind === "restricted" ? (
          <p className="text-sm text-charcoal/70">{s.recorded ? "A completed safety check is recorded in Earlydesk." : "No completed safety check is recorded."} The records themselves are admin only.</p>
        ) : (
          <p className="text-sm text-charcoal/70">Couldn&apos;t load safety checking just now. Refresh the page to try again.</p>
        )}
      </div>
      <div className="flex items-center justify-between border-t border-charcoal/10 px-5 py-3.5 sm:px-6">
        {s.kind === "admin" ? (
          <ProfileTargetButton variant="link" target={{ kind: "tab", tab: "safety", anchor: "panel-safety-checking" }}>
            Open safety checks
            <ChevronRightIcon className="h-4 w-4" />
          </ProfileTargetButton>
        ) : (
          <span className="text-sm text-charcoal/60">Admin only</span>
        )}
        <LockIcon className="h-4 w-4 text-charcoal/60" />
      </div>
    </section>
  );
}

/** Police vet results live in protected storage; this says whether one is on file. */
export function PoliceVetCard({ onFile }: { onFile: boolean }) {
  return (
    <section className={card} data-police-vet-summary>
      <div className="flex items-center justify-between gap-3 px-5 py-4 sm:px-6">
        <div>
          <p className="font-semibold text-charcoal">Police vet results</p>
          <p className="text-sm text-charcoal/70">{onFile ? "On file in protected storage" : "None on file"}</p>
        </div>
        <ProfileTargetButton variant="link" target={{ kind: "tab", tab: "safety", anchor: "panel-police-vets" }}>
          Open
          <ChevronRightIcon className="h-4 w-4" />
        </ProfileTargetButton>
      </div>
    </section>
  );
}
