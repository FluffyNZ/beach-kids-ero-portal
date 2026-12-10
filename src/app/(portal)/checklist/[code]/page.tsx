import Link from "next/link";
import { notFound } from "next/navigation";
import { getCriterionByCode, getCriterionHistory, type CriterionHistoryEntry } from "@/lib/data/checklist";
import { getEvidenceForCriterion, getEvidenceList } from "@/lib/data/evidence";
import { getTasksForCriterion } from "@/lib/data/actions";
import { EvidencePanel } from "@/components/checklist/evidence-panel";
import { EvidenceGuidancePanel } from "@/components/checklist/evidence-guidance-panel";
import { ActionsPanel } from "@/components/checklist/actions-panel";
import { ReviewInfoPanel } from "@/components/checklist/review-info-panel";
import { NotesField } from "@/components/checklist/notes-field";
import { FlagPanel } from "@/components/checklist/flag-panel";
import { AssessmentChoice, EvidenceStatusChoice } from "@/components/checklist/criterion-controls";
import { UnsavedGuard } from "@/components/checklist/unsaved-guard";
import { ChevronRightIcon, FlagIcon } from "@/components/icons";
import { CURRICULUM_EVIDENCE_GUIDANCE } from "@/lib/evidence-guidance";
import { ASSESSMENT_LABEL, EVIDENCE_LABEL, checklistQuery, shortDate } from "@/lib/checklist/attention";
import { nzTodayDateString, cn } from "@/lib/utils";

export async function generateMetadata({ params }: { params: { code: string } }) {
  return { title: `ERO criterion ${decodeURIComponent(params.code).toUpperCase()}` };
}

export const dynamic = "force-dynamic";

// One ERO criterion, in reading order: what the requirement is and where it
// comes from, then the working areas — Assessment → Evidence → Actions →
// Review. Each area changes only its own records.
export default async function CriterionDetailPage({
  params,
  searchParams,
}: {
  params: { code: string };
  searchParams?: { back?: string };
}) {
  const result = await getCriterionByCode(params.code.toUpperCase());
  if (!result) notFound();

  const { criterion, section } = result;
  const todayNz = nzTodayDateString();
  const evidenceGuidance = CURRICULUM_EVIDENCE_GUIDANCE[criterion.code];
  const a = criterion.assessment;

  const [linkedEvidence, libraryEvidence, tasks, history] = await Promise.all([
    getEvidenceForCriterion(criterion.id),
    getEvidenceList(),
    getTasksForCriterion(criterion.id),
    getCriterionHistory(criterion.id),
  ]);

  // Return to the checklist exactly as it was left (search, section and filter).
  const back = new URLSearchParams(searchParams?.back ?? "");
  const backQuery = checklistQuery({ q: back.get("q") ?? "", section: back.get("section") ?? "", need: back.get("need") ?? "" });
  const backHref = backQuery ? `/checklist?${backQuery}` : "/checklist";

  const openTasks = tasks.filter((t) => t.status !== "completed");
  const overdueTasks = openTasks.filter((t) => t.dueDate && t.dueDate < todayNz).length;
  const reviewOverdue = Boolean(a.next_review_date && a.next_review_date < todayNz);
  const na = a.compliance_status === "na";

  return (
    <UnsavedGuard>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-charcoal/70">
          <Link href={backHref} className="inline-flex items-center gap-1 font-medium text-charcoal/80 hover:text-charcoal">
            <ChevronRightIcon className="h-3.5 w-3.5 rotate-180" />
            {backQuery ? "Back to filtered checklist" : "ERO Checklist"}
          </Link>
          <span aria-hidden="true">·</span>
          <span>
            {section.code} {section.name}
          </span>
        </nav>

        <header className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-charcoal md:text-3xl">
              {criterion.code} — {criterion.title}
            </h1>
            {a.is_flagged && (
              <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-status-actionBg px-2.5 py-1 text-xs font-medium text-charcoal">
                <FlagIcon className="h-3.5 w-3.5 text-status-action" />
                Flagged
              </span>
            )}
          </div>
          {na && <p className="text-sm text-charcoal/70">Marked as not applying to this service.</p>}
          <nav aria-label="Status summary" className="flex flex-wrap gap-2 text-sm">
            <SummaryLink href="#assessment" label="Assessment" value={ASSESSMENT_LABEL[a.compliance_status]} tone={a.compliance_status === "yes" ? "ready" : a.compliance_status === "no" ? "action" : a.compliance_status === "unsure" ? "attention" : "neutral"} />
            <SummaryLink
              href="#evidence"
              label="Evidence"
              value={`${EVIDENCE_LABEL[a.evidence_status]} · ${linkedEvidence.length} file${linkedEvidence.length === 1 ? "" : "s"}`}
              tone={a.evidence_status === "ready" ? "ready" : a.evidence_status === "missing" && !na ? "action" : a.evidence_status === "partial" ? "attention" : "neutral"}
            />
            <SummaryLink href="#actions" label="Actions" value={openTasks.length === 0 ? "None open" : `${openTasks.length} open${overdueTasks ? ` · ${overdueTasks} overdue` : ""}`} tone={overdueTasks ? "action" : "neutral"} />
            <SummaryLink
              href="#review"
              label="Review"
              value={a.next_review_date ? `${reviewOverdue ? "Overdue" : "Next"} ${shortDate(a.next_review_date, todayNz)}` : "No date set"}
              tone={reviewOverdue ? "action" : "neutral"}
            />
          </nav>
        </header>

        <section aria-labelledby="requirement" className="card p-4 sm:p-5">
          <h2 id="requirement" className="text-xs font-semibold uppercase tracking-wide text-charcoal/60">
            Official ERO requirement
          </h2>
          <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-charcoal">{criterion.official_requirement}</p>
          {criterion.source_reference && <p className="mt-3 text-sm text-charcoal/70">Source: {criterion.source_reference}</p>}
        </section>

        {evidenceGuidance && <EvidenceGuidancePanel guidance={evidenceGuidance} />}

        <WorkArea id="assessment" step={1} title="Assessment" description="Your judgement of whether the requirement is met, with notes and an optional flag.">
          <AssessmentChoice criterionId={criterion.id} criterionCode={criterion.code} value={a.compliance_status} />
          <NotesField criterionId={criterion.id} criterionCode={criterion.code} initialValue={a.management_notes ?? ""} />
          <FlagPanel criterionId={criterion.id} criterionCode={criterion.code} isFlagged={a.is_flagged} flagNotes={a.flag_notes} />
        </WorkArea>

        <WorkArea id="evidence" step={2} title="Evidence" description="The files that show it, and whether they cover the requirement.">
          <EvidenceStatusChoice criterionId={criterion.id} criterionCode={criterion.code} value={a.evidence_status} linkedFiles={linkedEvidence.length} />
          <EvidencePanel
            criterionId={criterion.id}
            criterionCode={criterion.code}
            linkedEvidence={linkedEvidence}
            libraryEvidence={libraryEvidence}
            evidenceStatusLabel={EVIDENCE_LABEL[a.evidence_status]}
          />
        </WorkArea>

        <WorkArea id="actions" step={3} title="Actions" description="Follow-up tasks for this criterion. They’re the same records as in Tasks.">
          <ActionsPanel criterion={{ id: criterion.id, code: criterion.code, title: criterion.title }} tasks={tasks} todayNz={todayNz} />
        </WorkArea>

        <WorkArea id="review" step={4} title="Review" description="When this criterion was last reviewed and when to look at it again.">
          <ReviewInfoPanel
            criterionId={criterion.id}
            criterionCode={criterion.code}
            lastReviewedAt={a.last_reviewed_at}
            nextReviewDate={a.next_review_date}
            reviewedByName={a.reviewed_by_name}
            todayNz={todayNz}
          />
          <History entries={history} />
        </WorkArea>
      </div>
    </UnsavedGuard>
  );
}

const TONE: Record<string, string> = {
  ready: "bg-status-readyBg",
  attention: "bg-status-attentionBg",
  action: "bg-status-actionBg",
  neutral: "bg-charcoal/[0.06]",
};

function SummaryLink({ href, label, value, tone }: { href: string; label: string; value: string; tone: keyof typeof TONE }) {
  return (
    <a href={href} className={cn("rounded-lg px-2.5 py-1.5 text-charcoal hover:ring-1 hover:ring-lilac-400", TONE[tone])}>
      <span className="text-charcoal/70">{label}: </span>
      <span className="font-medium">{value}</span>
    </a>
  );
}

function WorkArea({ id, step, title, description, children }: { id: string; step: number; title: string; description: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="card scroll-mt-4 p-4 sm:p-5">
      <div className="mb-4 flex items-start gap-3">
        <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-lilac-100 text-sm font-semibold text-lilac-700">
          {step}
        </span>
        <div>
          <h2 id={`${id}-heading`} className="text-lg font-semibold text-charcoal">
            {title}
          </h2>
          <p className="text-sm text-charcoal/70">{description}</p>
        </div>
      </div>
      <div className="flex flex-col gap-5">{children}</div>
    </section>
  );
}

const ASSESS_WORDS: Record<string, string> = { not_assessed: "Not assessed", yes: "Yes", no: "No", unsure: "Unsure", na: "N/A" };
const EVIDENCE_WORDS: Record<string, string> = { missing: "Missing", partial: "Partial", ready: "Ready", not_required: "Not required" };

/** "8 Dec 2026, 2:15 pm" in New Zealand time (the server runs in UTC). */
function nzDateTime(ts: string): string {
  return new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Pacific/Auckland" }).format(new Date(ts));
}

/** Activity-log wording made readable; anything unrecognised is shown as recorded. */
function describe(e: CriterionHistoryEntry): string {
  const m = e.description.match(/^(Compliance|Evidence) status set to "([a-z_]+)"$/);
  if (m) return m[1] === "Compliance" ? `Assessment set to ${ASSESS_WORDS[m[2]] ?? m[2]}` : `Evidence status set to ${EVIDENCE_WORDS[m[2]] ?? m[2]}`;
  return e.description;
}

function History({ entries }: { entries: CriterionHistoryEntry[] }) {
  return (
    <details className="group rounded-xl border border-charcoal/10">
      <summary className="flex cursor-pointer list-none items-center justify-between px-3.5 py-2.5 text-sm font-medium text-charcoal [&::-webkit-details-marker]:hidden">
        History ({entries.length})
        <span className="text-lilac-700 group-open:hidden">Show</span>
        <span className="hidden text-lilac-700 group-open:inline">Hide</span>
      </summary>
      {entries.length === 0 ? (
        <p className="border-t border-charcoal/10 px-3.5 py-3 text-sm text-charcoal/70">Nothing recorded yet.</p>
      ) : (
        <ol className="divide-y divide-charcoal/10 border-t border-charcoal/10">
          {entries.map((e) => (
            <li key={e.id} className="flex flex-col gap-0.5 px-3.5 py-2 text-sm sm:flex-row sm:gap-4">
              <span className="shrink-0 text-charcoal/60 sm:w-44">{nzDateTime(e.at)}</span>
              <span className="text-charcoal">
                {describe(e)}
                {e.byName && <span className="text-charcoal/60"> · {e.byName}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}
