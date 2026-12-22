import { getAuditPackData } from "@/lib/data/audit-pack";
import { getIeAuditPack } from "@/lib/data/evaluation";
import { ERO_FIELDS } from "@/lib/evaluation/outputs";
import { StatusPill } from "@/components/ui/status-pill";
import { PageHeader } from "@/components/ui/page-header";
import { PrintButton } from "@/components/audit-pack/print-button";
import {
  COMPLIANCE_LABEL,
  EVIDENCE_STATUS_LABEL,
  ACTION_PRIORITY_LABEL,
  complianceTone,
  evidenceTone,
  priorityTone,
} from "@/lib/constants";
import { formatDate, formatDateTime } from "@/lib/utils";

export const metadata = { title: "Audit Pack" };

export const dynamic = "force-dynamic";

const H2 = "mb-3 text-lg font-semibold text-charcoal";
const EMPTY = "text-sm text-charcoal/70";

export default async function AuditPackPage() {
  const data = await getAuditPackData();
  // Internal evaluation (0157): only summaries management chose to include here.
  const ie = await getIeAuditPack();
  const allCriteria = data.sections.flatMap((s) => s.criteria);

  // What the printed pack contains, in the order it's printed — each line
  // jumps to that part of the preview below.
  const contents = [
    ...data.sections.map((s) => ({ href: `#pack-${s.id}`, label: `${s.code} — ${s.name}`, detail: `${s.criteria.length} ${s.criteria.length === 1 ? "criterion" : "criteria"}` })),
    { href: "#pack-non-compliance", label: "Areas of self-identified non-compliance", detail: `${data.nonCompliant.length}` },
    { href: "#pack-actions", label: "Corrective actions underway", detail: `${data.actionsUnderway.length}` },
    { href: "#pack-unsure", label: "Items marked unsure", detail: `${data.unsure.length}` },
    { href: "#pack-evidence", label: "Evidence index", detail: `${data.evidenceIndex.length} documents` },
    ...(ie.items.length ? [{ href: "#pack-internal-evaluation", label: "Internal evaluation summaries", detail: `${ie.items.length}` }] : []),
  ];

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 print:max-w-none">
      <div className="flex flex-col gap-5 print:hidden">
        <PageHeader
          title="Audit Pack"
          description="A summary of the ERO self-audit, ready to print or save as a PDF for the review team."
          actions={<PrintButton variant="primary" />}
        />

        <section aria-labelledby="pack-contents" className="card p-4 sm:p-5">
          <h2 id="pack-contents" className="text-base font-semibold text-charcoal">
            What this pack includes
          </h2>
          <p className="mt-1 text-sm text-charcoal/70">
            Below is a preview of exactly what prints. To export it, choose <span className="font-medium text-charcoal">Print / Save as PDF</span> and
            pick &ldquo;Save as PDF&rdquo; as the printer. It&apos;s built from current records each time you open this page.
          </p>
          <ol className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
            {contents.map((c) => (
              <li key={c.href} className="flex min-w-0 items-baseline justify-between gap-3">
                <a href={c.href} className="min-w-0 font-medium text-lilac-700 [overflow-wrap:anywhere] underline-offset-4 hover:underline">
                  {c.label}
                </a>
                <span className="shrink-0 tabular-nums text-charcoal/70">{c.detail}</span>
              </li>
            ))}
          </ol>
          <p className="mt-3 border-t border-charcoal/10 pt-3 text-sm text-charcoal/80" data-audit-registers>
            Staff registers to bring alongside it:{" "}
            <a href="/staff/registrations/pdf" target="_blank" rel="noopener" className="font-medium text-lilac-700 underline-offset-4 hover:underline" data-audit-registrations-pdf>Teaching Council registrations (PDF)</a>
            {" "}· manager and admin logins.
          </p>
        </section>

        <h2 className="text-sm font-semibold uppercase tracking-wide text-charcoal/70">Preview</h2>
      </div>

      {/* The printed pack starts here: its title and generated time print exactly as before. */}
      <div>
        <p className="text-2xl font-bold tracking-tight text-charcoal md:text-3xl" role="heading" aria-level={2}>
          Beach Kids ERO Self-Audit Summary
        </p>
        <p className="mt-1 text-sm text-charcoal/70">Generated {formatDateTime(data.generatedAt)}</p>
      </div>

      {allCriteria.length === 0 && (
        <div className="card bg-lilac-50 p-5 text-sm text-charcoal">
          No ERO criteria are loaded yet — this pack will populate automatically once the official checklist has
          been seeded.
        </div>
      )}

      {data.sections.map((section) => (
        <section key={section.id} id={`pack-${section.id}`} className="scroll-mt-24 break-inside-avoid">
          <h2 className={H2}>
            {section.code} — {section.name}
          </h2>
          {section.criteria.length === 0 ? (
            <p className={EMPTY}>No criteria in this section.</p>
          ) : (
            <div className="card overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead>
                  <tr className="border-b border-charcoal/10 text-xs uppercase tracking-wide text-charcoal/70">
                    <th className="px-4 py-3 font-medium">Criterion</th>
                    <th className="px-4 py-3 font-medium">Official requirement</th>
                    <th className="px-4 py-3 font-medium">Compliance</th>
                    <th className="px-4 py-3 font-medium">Evidence</th>
                    <th className="px-4 py-3 font-medium"># Evidence</th>
                    <th className="px-4 py-3 font-medium">Open actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-charcoal/10">
                  {section.criteria.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-3 font-medium text-charcoal">{c.code}</td>
                      <td className="max-w-md px-4 py-3 text-charcoal/80">{c.official_requirement}</td>
                      <td className="px-4 py-3">
                        <StatusPill tone={complianceTone(c.assessment.compliance_status)}>
                          {COMPLIANCE_LABEL[c.assessment.compliance_status]}
                        </StatusPill>
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill tone={evidenceTone(c.assessment.evidence_status)}>
                          {EVIDENCE_STATUS_LABEL[c.assessment.evidence_status]}
                        </StatusPill>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-charcoal/80">{c.evidence_count}</td>
                      <td className="px-4 py-3 tabular-nums text-charcoal/80">{c.open_actions_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}

      <section id="pack-non-compliance" className="scroll-mt-24 break-inside-avoid">
        <h2 className={H2}>Areas of Self-Identified Non-Compliance</h2>
        {data.nonCompliant.length === 0 ? (
          <p className={EMPTY}>None recorded.</p>
        ) : (
          <ul className="card divide-y divide-charcoal/10">
            {data.nonCompliant.map((c) => (
              <li key={c.id} className="px-5 py-3">
                <p className="text-sm font-medium text-charcoal">{c.code} — {c.title}</p>
                {c.assessment.management_notes && (
                  <p className="mt-0.5 text-xs text-charcoal/70">{c.assessment.management_notes}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section id="pack-actions" className="scroll-mt-24 break-inside-avoid">
        <h2 className={H2}>Corrective Actions Underway</h2>
        {data.actionsUnderway.length === 0 ? (
          <p className={EMPTY}>No open actions.</p>
        ) : (
          <ul className="card divide-y divide-charcoal/10">
            {data.actionsUnderway.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-charcoal">
                    {a.criterion_code} — {a.description}
                  </p>
                  <p className="text-xs text-charcoal/70">
                    {a.responsible_person} · due {formatDate(a.due_date)}
                  </p>
                </div>
                <StatusPill tone={priorityTone(a.priority)}>{ACTION_PRIORITY_LABEL[a.priority]}</StatusPill>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section id="pack-unsure" className="scroll-mt-24 break-inside-avoid">
        <h2 className={H2}>Items Marked Unsure</h2>
        {data.unsure.length === 0 ? (
          <p className={EMPTY}>None recorded.</p>
        ) : (
          <ul className="card divide-y divide-charcoal/10">
            {data.unsure.map((c) => (
              <li key={c.id} className="px-5 py-3 text-sm font-medium text-charcoal">
                {c.code} — {c.title}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section id="pack-evidence" className="scroll-mt-24 break-inside-avoid">
        <h2 className={H2}>Evidence Index</h2>
        {data.evidenceIndex.length === 0 ? (
          <p className={EMPTY}>No evidence uploaded yet.</p>
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead>
                <tr className="border-b border-charcoal/10 text-xs uppercase tracking-wide text-charcoal/70">
                  <th className="px-4 py-3 font-medium">Title</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 font-medium">Linked criteria</th>
                  <th className="px-4 py-3 font-medium">Uploaded</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/10">
                {data.evidenceIndex.map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-3 text-charcoal [overflow-wrap:anywhere]">{e.title}</td>
                    <td className="px-4 py-3 text-charcoal/80">{e.category ?? "—"}</td>
                    <td className="px-4 py-3 text-charcoal/80">
                      {e.linked_criteria.map((l) => l.code).join(", ") || "—"}
                    </td>
                    <td className="px-4 py-3 text-charcoal/80">{formatDate(e.uploaded_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {ie.items.length > 0 && (
        <section id="pack-internal-evaluation" className="scroll-mt-24" data-ie-audit>
          <h2 className={H2}>Internal evaluation summaries</h2>
          <p className="mb-3 text-sm text-charcoal/70">Approved, de-identified summaries management included in the pack. Originals and drafts are never part of it.</p>
          <div className="flex flex-col gap-4">
            {ie.items.map((it) => (
              <article key={it.id} className="card break-inside-avoid p-5">
                <p className="text-xs font-semibold uppercase tracking-wide text-charcoal/60">
                  Version {it.outputVersion}{it.interim ? " · Interim" : ""} · Released {formatDateTime(it.releasedAt)}{it.releasedBy ? ` by ${it.releasedBy}` : ""}
                </p>
                <h3 className="mt-1 text-base font-semibold">{String(it.content?.focus ?? it.themeTitle)}</h3>
                {ERO_FIELDS.filter((f) => f.key !== "focus" && String(it.content?.[f.key] ?? "").trim()).map((f) => (
                  <div key={f.key} className="mt-2">
                    <p className="text-sm font-medium">{f.label}</p>
                    <p className="whitespace-pre-line text-sm text-charcoal/85">{String(it.content[f.key])}</p>
                  </div>
                ))}
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
