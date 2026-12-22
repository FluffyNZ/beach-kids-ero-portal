"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { correctReview, issueReview, openGrowthFile, saveReview, setReviewItems, startReview } from "@/lib/actions/growth";
import { Avatar, GrowthNotice, WorkTile, growthCard } from "@/components/growth/bits";
import { Drawer } from "@/components/ui/drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { ArrowRightIcon, ChevronRightIcon, DocumentIcon, ExternalLinkIcon, LockIcon, PlusIcon } from "@/components/icons";
import { CERTIFICATES, JUDGEMENTS, PARTICIPATION, STANDARDS_2026, STANDARDS_SOURCE, WORK_TYPE_LABEL, firstName, labelOf, nzDateLong, nzDayMonth } from "@/lib/growth/constants";
import type { ReviewWorkspaceData } from "@/lib/data/growth";
import { cn } from "@/lib/utils";

/** Stage 4: the assigned reviewer reads the work selected for review, records
 * participation and a professional judgement (separate decisions, both left
 * blank until chosen), and issues a dated, locked statement. */
export function ReviewWorkspace({ data, basePath, entryBase }: { data: ReviewWorkspaceData; basePath: string; entryBase: string }) {
  const router = useRouter();
  const r = data.review;
  const first = firstName(data.staff.name);
  const [f, setF] = useState({
    certificateType: r?.certificate_type ?? "",
    participation: r?.participation ?? "",
    changesText: r?.changes_text ?? "",
    judgement: r?.judgement ?? "",
    teReoProgress: r?.te_reo_progress ?? "",
    nextSteps: r?.next_steps ?? "",
    supportPlan: r?.support_plan ?? "",
    followUpOn: r?.follow_up_on ?? "",
  });
  const [editVersion, setEditVersion] = useState(r?.edit_version ?? 1);
  const [more, setMore] = useState(Boolean(r?.te_reo_progress || r?.next_steps || r?.support_plan));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | "select" | "preview" | "issue" | "standards" | "correct">(null);
  const [chosen, setChosen] = useState<string[]>(data.items.map((i) => i.entry_version_id));
  const [eligible, setEligible] = useState(false);
  const [reason, setReason] = useState("");
  const [dirty, setDirty] = useState(false);
  const draft = r?.status === "draft";
  const issued = r?.status === "issued";
  const set = (k: keyof typeof f, v: string) => {
    setF({ ...f, [k]: v });
    setDirty(true);
  };

  if (data.state !== "ok") {
    const msg =
      data.state === "own"
        ? { title: "You can't review your own cycle", body: "Your annual statement is written by your assigned reviewer. You'll find it in My growth once it's issued." }
        : data.state === "not_reviewer"
          ? { title: "Only the assigned reviewer can open this review", body: `An admin can assign a reviewer for ${data.staff.name} in Settings → Users & access → Professional growth. Confirm their eligibility and any conflicts outside Earlydesk first.` }
          : data.state === "setup"
            ? { title: "Annual reviews aren't switched on yet", body: "They need the 0156 database update." }
            : { title: "No growth cycle to review", body: "Management can start a cycle on the staff profile." };
    return <GrowthNotice tone={data.state === "setup" ? "setup" : "denied"} title={msg.title} body={msg.body} />;
  }

  const cycle = data.cycles.find((c) => c.id === data.cycleId);

  async function save(): Promise<number | null> {
    if (!r) return null;
    setError(null);
    setBusy("save");
    const res = await saveReview(r.id, editVersion, { ...f, eligibilityConfirmed: eligible });
    setBusy(null);
    if (!res.ok) {
      setError(res.error);
      return null;
    }
    setEditVersion(res.editVersion);
    setDirty(false);
    return res.editVersion;
  }

  async function issue() {
    if (!r) return;
    if (!eligible) return setError("Confirm your eligibility and that you have no conflict before issuing.");
    setBusy("issue");
    const v = await save();
    if (v === null) return setBusy(null);
    const res = await issueReview(r.id, v);
    setBusy(null);
    if (!res.ok) return setError(res.error);
    setSheet(null);
    setNotice(`Issued. ${first} can now read it in My growth.`);
    router.refresh();
  }

  const selected = data.reviewable.filter((x) => chosen.includes(x.versionId));
  const itemRows = issued ? data.items.map((i) => ({ key: i.entry_version_id, title: i.title, workType: i.work_type, date: i.work_date, entryId: data.reviewable.find((x) => x.versionId === i.entry_version_id)?.entryId ?? null })) : selected.map((x) => ({ key: x.versionId, title: x.title, workType: x.workType, date: x.workDate, entryId: x.entryId }));

  const statement = (
    <div className="flex flex-col gap-4 text-[0.98rem]" data-statement-preview>
      <p className="rounded-xl bg-lilac-50 px-4 py-3 text-sm text-charcoal">Preview. This is how the statement will read. Attachments and drafts are never included.</p>
      <dl className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-4 gap-y-2">
        <dt className="text-charcoal/60">Teacher</dt><dd className="font-semibold">{data.staff.name}</dd>
        <dt className="text-charcoal/60">Cycle</dt><dd>{cycle?.title}</dd>
        <dt className="text-charcoal/60">Certificate pathway</dt><dd>{f.certificateType ? labelOf(CERTIFICATES, f.certificateType) : "Not recorded"}</dd>
        <dt className="text-charcoal/60">Participation</dt><dd>{f.participation ? labelOf(PARTICIPATION, f.participation) : "Not chosen yet"}</dd>
        <dt className="text-charcoal/60">Judgement</dt><dd>{f.judgement ? labelOf(JUDGEMENTS, f.judgement) : "Not chosen yet"}</dd>
      </dl>
      <div><p className="font-semibold">What changed for tamariki</p><p className="whitespace-pre-line text-charcoal/80">{f.changesText || "—"}</p></div>
      {f.teReoProgress && <div><p className="font-semibold">Progress in te reo me ngā tikanga Māori</p><p className="whitespace-pre-line text-charcoal/80">{f.teReoProgress}</p></div>}
      {f.nextSteps && <div><p className="font-semibold">Next steps</p><p className="whitespace-pre-line text-charcoal/80">{f.nextSteps}</p></div>}
      {(f.supportPlan || f.followUpOn) && <div><p className="font-semibold">Support and review date</p><p className="whitespace-pre-line text-charcoal/80">{f.supportPlan}{f.followUpOn ? `\nTo be reviewed by ${nzDateLong(f.followUpOn)}.` : ""}</p></div>}
      <div>
        <p className="font-semibold">Work selected for review</p>
        <ul className="text-charcoal/80">{itemRows.length ? itemRows.map((i) => <li key={i.key}>{i.title} · {WORK_TYPE_LABEL[i.workType] ?? "Work"} · {nzDateLong(i.date)}</li>) : <li>None selected</li>}</ul>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-6" data-review-workspace>
      <section className={cn(growthCard, "flex flex-wrap items-center gap-4 px-5 py-5 sm:px-7")}>
        <Avatar name={data.staff.name} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-[1.6rem] font-semibold tracking-tight text-charcoal">{data.staff.name}</h1>
          <p className="text-charcoal/65">{[data.staff.roomName, cycle?.title, f.certificateType ? labelOf(CERTIFICATES, f.certificateType) : null].filter(Boolean).join(" · ")}</p>
        </div>
        {r && <StatusPill tone={issued ? "ready" : "attention"}>{issued ? `Issued${r.statement_version > 1 ? ` · v${r.statement_version}` : ""}` : r.supersedes_id ? `Correction draft · v${r.statement_version}` : "Draft"}</StatusPill>}
        {r && (
          <button type="button" className="btn-secondary min-h-[48px] px-5" onClick={() => (issued && r.pdf_path ? void openGrowthFile(r.pdf_path).then((x) => (x.ok ? window.open(x.url, "_blank", "noopener,noreferrer") : setError(x.error))) : setSheet("preview"))} data-preview-statement>
            <DocumentIcon className="h-5 w-5" />
            {issued ? "Open statement PDF" : "Preview statement"}
          </button>
        )}
      </section>

      {data.cycles.length > 1 && (
        <label className="flex flex-wrap items-center gap-3 text-sm">
          <span className="font-semibold text-charcoal">Cycle</span>
          <select className="input min-h-[44px] w-auto" value={data.cycleId ?? ""} onChange={(e) => router.push(`${basePath}?cycle=${e.target.value}`)} data-review-cycle>
            {data.cycles.map((c) => <option key={c.id} value={c.id}>{c.title}{c.status === "closed" ? " (closed)" : ""}</option>)}
          </select>
        </label>
      )}
      {notice && <p role="status" className="rounded-2xl bg-status-readyBg px-4 py-3 text-sm text-charcoal" data-review-notice>{notice}</p>}

      {!r ? (
        <GrowthNotice
          title={`No statement for ${cycle?.title ?? "this cycle"} yet`}
          body="Start a draft. Nothing is issued or shown to the teacher until you choose Review and issue."
          action={
            <button type="button" className="btn-primary min-h-[48px]" disabled={Boolean(busy)} onClick={async () => { setBusy("start"); const res = await startReview(data.staff.id, data.cycleId as string); setBusy(null); if (!res.ok) return setError(res.error); router.refresh(); }} data-start-review>
              <PlusIcon className="h-4 w-4" /> Start the annual statement
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <section className={cn(growthCard, "flex flex-col gap-5 px-5 py-6 sm:px-8")} data-statement-form>
            <h2 className="text-[1.45rem] font-semibold text-charcoal">Annual statement</h2>
            {r.supersedes_id && <p className="rounded-xl bg-status-attentionBg px-4 py-2.5 text-sm text-charcoal">Correcting version {r.statement_version - 1}: {r.correction_reason}</p>}
            <label className="block">
              <span className="mb-1.5 block font-semibold text-charcoal">Certificate type</span>
              <select className="input min-h-[52px]" disabled={!draft} value={f.certificateType} onChange={(e) => set("certificateType", e.target.value)} data-certificate>
                <option value="">Not recorded</option>
                {CERTIFICATES.map((c) => <option key={c.key} value={c.key}>{c.label} — {c.detail}</option>)}
              </select>
              <span className="mt-1 block text-xs text-charcoal/60">Confirm it from the teacher&apos;s practising certificate. Earlydesk never works it out.</span>
            </label>
            <label className="block">
              <span className="mb-1.5 block font-semibold text-charcoal">Participation in the agreed cycle</span>
              <select className="input min-h-[52px]" disabled={!draft} value={f.participation} onChange={(e) => set("participation", e.target.value)} data-participation>
                <option value="">Choose…</option>
                {PARTICIPATION.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block font-semibold text-charcoal">What changed for tamariki?</span>
              <textarea className="input min-h-[120px] text-[1rem] leading-relaxed" disabled={!draft} value={f.changesText} onChange={(e) => set("changesText", e.target.value)} data-changes />
            </label>
            <label className="block">
              <span className="mb-1.5 block font-semibold text-charcoal">Professional judgement against the 2026 Standards</span>
              <select className="input min-h-[52px]" disabled={!draft} value={f.judgement} onChange={(e) => set("judgement", e.target.value)} data-judgement>
                <option value="">Choose a judgement</option>
                {JUDGEMENTS.map((j) => <option key={j.key} value={j.key}>{j.label}</option>)}
              </select>
              {f.judgement === "unresolved" && <span className="mt-1 block text-sm text-charcoal/70">Add the support that will be given and a review date below. This isn&apos;t a fail and records no final outcome.</span>}
            </label>
            {more || f.judgement === "unresolved" ? (
              <div className="flex flex-col gap-4" data-more>
                <label className="block">
                  <span className="mb-1.5 block font-semibold text-charcoal">Progress in te reo me ngā tikanga Māori</span>
                  <textarea className="input min-h-[90px]" disabled={!draft} value={f.teReoProgress} onChange={(e) => set("teReoProgress", e.target.value)} data-te-reo />
                </label>
                <label className="block">
                  <span className="mb-1.5 block font-semibold text-charcoal">Next steps</span>
                  <textarea className="input min-h-[90px]" disabled={!draft} value={f.nextSteps} onChange={(e) => set("nextSteps", e.target.value)} data-next-steps />
                </label>
                <label className="block">
                  <span className="mb-1.5 block font-semibold text-charcoal">Support to be given {f.judgement === "unresolved" ? "" : <span className="font-normal text-charcoal/55">Optional</span>}</span>
                  <textarea className="input min-h-[80px]" disabled={!draft} value={f.supportPlan} onChange={(e) => set("supportPlan", e.target.value)} data-support />
                </label>
                <label className="block">
                  <span className="mb-1.5 block font-semibold text-charcoal">Review date {f.judgement === "unresolved" ? "" : <span className="font-normal text-charcoal/55">Optional</span>}</span>
                  <input type="date" className="input min-h-[48px]" disabled={!draft} value={f.followUpOn} onChange={(e) => set("followUpOn", e.target.value)} data-follow-up />
                </label>
              </div>
            ) : (
              <button type="button" className="inline-flex min-h-[44px] items-center gap-2 self-start font-semibold text-lilac-700 hover:underline" onClick={() => setMore(true)} data-show-more>
                <PlusIcon className="h-5 w-5 rounded-full border border-lilac-700 p-0.5" />
                Add progress in te reo me ngā tikanga Māori and next steps
              </button>
            )}
            {error && <p role="alert" className="rounded-xl bg-status-actionBg px-4 py-3 text-sm text-charcoal" data-review-error>{error}</p>}
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-charcoal/10 pt-5">
              <span className="mr-auto text-charcoal/65" data-issue-state>
                {issued ? `Issued ${nzDateLong(r.issued_on)}.${data.ack ? ` ${first} acknowledged receipt on ${nzDateLong(data.ack.acknowledged_at.slice(0, 10))}.` : ` ${first} hasn't acknowledged it yet.`}` : dirty ? "Unsaved changes." : "Nothing has been issued."}
              </span>
              {draft && (
                <>
                  <button type="button" className="btn-secondary min-h-[52px] px-6" disabled={Boolean(busy)} onClick={async () => { if ((await save()) !== null) setNotice("Draft saved. Only you can see it."); }} data-save-review>
                    {busy === "save" ? "Saving…" : "Save draft"}
                  </button>
                  <button type="button" className="btn-primary min-h-[52px] px-6" disabled={Boolean(busy)} onClick={() => { setError(null); setSheet("issue"); }} data-review-issue>
                    <ArrowRightIcon className="h-4 w-4" /> Review and issue
                  </button>
                </>
              )}
              {issued && !data.history.some((h) => h.supersedes_id === r.id) && (
                <button type="button" className="btn-secondary min-h-[48px]" onClick={() => setSheet("correct")} data-correct>Issue a correction</button>
              )}
            </div>
            {issued && data.ack?.response && (
              <div className="rounded-2xl bg-charcoal/[0.03] px-4 py-3" data-teacher-response>
                <p className="text-sm font-semibold text-charcoal">{first}&apos;s response</p>
                <p className="whitespace-pre-line text-charcoal/80">{data.ack.response}</p>
              </div>
            )}
            {data.history.length > 1 && (
              <div className="border-t border-charcoal/10 pt-4 text-sm" data-review-history>
                <p className="font-semibold text-charcoal">Versions</p>
                <ul className="mt-1 text-charcoal/75">
                  {data.history.map((h) => (
                    <li key={h.id}>Version {h.statement_version} · {h.status === "issued" ? `issued ${nzDateLong(h.issued_on)}` : "draft"}{h.correction_reason ? ` · ${h.correction_reason}` : ""}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <div className="flex flex-col gap-6">
            <section className={cn(growthCard, "px-5 py-5 sm:px-7")} data-selected-for-review>
              <div className="flex items-center justify-between">
                <h2 className="text-[1.3rem] font-semibold text-charcoal">Selected for review</h2>
                {draft && <button type="button" className="min-h-[44px] rounded-lg px-2 font-semibold text-lilac-700 hover:bg-lilac-50" onClick={() => setSheet("select")} data-edit-selection>Edit</button>}
              </div>
              {itemRows.length === 0 ? (
                <p className="py-4 text-sm text-charcoal/65">{data.reviewable.length ? "Nothing selected yet. Choose Edit to select work." : `Nothing has been shared with you for this cycle. Only work ${first} or others shared with you can be selected.`}</p>
              ) : (
                <ul className="mt-2 divide-y divide-charcoal/10">
                  {itemRows.map((i) => (
                    <li key={i.key}>
                      <Link href={i.entryId ? `${entryBase}/${i.entryId}` : "#"} className="flex min-h-[64px] items-center gap-4 py-3 hover:bg-charcoal/[0.02]" data-review-item>
                        <WorkTile workType={i.workType} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold text-charcoal">{i.title}</span>
                          <span className="block text-sm text-charcoal/65">{WORK_TYPE_LABEL[i.workType] ?? "Work"} · {nzDayMonth(i.date)}</span>
                        </span>
                        <ChevronRightIcon className="h-4 w-4 text-charcoal/45" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className={cn(growthCard, "px-5 py-5 sm:px-7")}>
              <h2 className="text-[1.3rem] font-semibold text-charcoal">2026 Standards</h2>
              <button type="button" className="mt-3 inline-flex min-h-[44px] items-center gap-2 font-semibold text-lilac-700 hover:underline" onClick={() => setSheet("standards")} data-view-standards>
                View all eight standards <ArrowRightIcon className="h-4 w-4" />
              </button>
              <p className="mt-4 flex items-start gap-3 border-t border-charcoal/10 pt-4 text-charcoal/70">
                <LockIcon className="mt-0.5 h-5 w-5 shrink-0" />
                Only the assigned reviewer can issue this statement. {first} receives a copy in My growth after issue.
              </p>
            </section>
            {f.certificateType === "tomua" && (
              <section className={cn(growthCard, "px-5 py-5 sm:px-7")} data-induction>
                <h2 className="text-lg font-semibold text-charcoal">Induction and mentoring</h2>
                <p className="mt-1 text-sm text-charcoal/70">
                  Mentor: {data.people.filter((p) => p.capabilities.includes("mentor")).map((p) => p.name).join(", ") || "none assigned — an admin can assign a Tūturu mentor in Users & access"}
                </p>
                <ul className="mt-2 text-sm text-charcoal/80">
                  {data.mentoring.length ? data.mentoring.map((m) => <li key={m.id}>{nzDateLong(m.scheduledOn)} · {m.status}{m.purpose ? ` · ${m.purpose}` : ""}</li>) : <li>No mentoring meetings recorded in this cycle yet.</li>}
                </ul>
              </section>
            )}
          </div>
        </div>
      )}

      <Drawer open={sheet === "select"} onRequestClose={() => setSheet(null)} title="Select work for review" description="Only work shared with you is listed. Each item is kept as the version you select.">
        <ul className="flex flex-col gap-2" data-select-list>
          {data.reviewable.map((x) => (
            <li key={x.versionId}>
              <label className="flex min-h-[56px] items-center gap-3 rounded-xl border border-charcoal/10 px-3 py-2">
                <input type="checkbox" className="h-5 w-5 accent-lilac-700" checked={chosen.includes(x.versionId)} onChange={(e) => setChosen(e.target.checked ? [...chosen, x.versionId] : chosen.filter((c) => c !== x.versionId))} data-select-item={x.entryId} />
                <span className="min-w-0">
                  <span className="block font-semibold text-charcoal">{x.title}</span>
                  <span className="block text-sm text-charcoal/65">{x.typeLabel} · {nzDayMonth(x.workDate)} · {x.authorName}{x.version > 1 ? ` · version ${x.version}` : ""}</span>
                </span>
              </label>
            </li>
          ))}
          {!data.reviewable.length && <li className="text-sm text-charcoal/65">Nothing has been shared with you for this cycle.</li>}
        </ul>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost min-h-[44px]" onClick={() => setSheet(null)}>Cancel</button>
          <button type="button" className="btn-primary min-h-[44px]" onClick={async () => { const res = await setReviewItems(r!.id, chosen); if (!res.ok) return setError(res.error); setSheet(null); router.refresh(); }} data-save-selection>Save selection</button>
        </div>
      </Drawer>
      <Drawer open={sheet === "preview"} onRequestClose={() => setSheet(null)} title="Statement preview" description={`${data.staff.name} · ${cycle?.title ?? ""}`}>
        {statement}
      </Drawer>
      <Drawer open={sheet === "standards"} onRequestClose={() => setSheet(null)} title="The eight 2026 Standards" description="Used for the 2027 cycle. Tags are prompts for discussion — no upload is needed for each standard.">
        <ol className="flex flex-col gap-3" data-standards>
          {STANDARDS_2026.map((s, i) => (
            <li key={s} className="flex items-start gap-3"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-lilac-50 text-sm font-semibold text-lilac-700">{i + 1}</span><span className="pt-1">{s}</span></li>
          ))}
        </ol>
        <a href={STANDARDS_SOURCE} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex items-center gap-2 font-semibold text-lilac-700 hover:underline">
          Full official wording (Teaching Council) <ExternalLinkIcon className="h-4 w-4" />
        </a>
      </Drawer>
      <Drawer open={sheet === "issue"} onRequestClose={() => setSheet(null)} title="Review and issue" description={`${first} will be able to read this in My growth. It can't be changed after it's issued, only corrected.`}>
        {statement}
        <label className="mt-5 flex items-start gap-3 rounded-2xl border border-charcoal/15 p-4" data-eligibility>
          <input type="checkbox" className="mt-0.5 h-5 w-5 accent-lilac-700" checked={eligible} onChange={(e) => setEligible(e.target.checked)} data-eligibility-check />
          <span className="text-sm text-charcoal">I&apos;ve confirmed outside Earlydesk that I&apos;m eligible to issue this statement and have no conflict of interest. Earlydesk doesn&apos;t submit anything to the Teaching Council.</span>
        </label>
        {error && <p role="alert" className="mt-3 rounded-xl bg-status-actionBg px-4 py-3 text-sm text-charcoal" data-issue-error>{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost min-h-[48px]" onClick={() => setSheet(null)}>Go back</button>
          <button type="button" className="btn-primary min-h-[48px]" disabled={Boolean(busy) || !eligible} onClick={() => void issue()} data-confirm-issue>{busy === "issue" ? "Issuing…" : "Issue statement"}</button>
        </div>
      </Drawer>
      <Drawer open={sheet === "correct"} onRequestClose={() => setSheet(null)} title="Issue a correction" description="The issued version stays exactly as it was. The correction becomes a new, dated version linked to it.">
        <label className="block">
          <span className="mb-1.5 block font-semibold text-charcoal">What is being corrected?</span>
          <textarea className="input min-h-[90px]" value={reason} onChange={(e) => setReason(e.target.value)} data-correct-reason />
        </label>
        {error && <p role="alert" className="mt-3 rounded-xl bg-status-actionBg px-4 py-3 text-sm text-charcoal">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost min-h-[44px]" onClick={() => setSheet(null)}>Cancel</button>
          <button type="button" className="btn-primary min-h-[44px]" onClick={async () => { const res = await correctReview(r!.id, reason); if (!res.ok) return setError(res.error); setSheet(null); router.refresh(); }} data-correct-start>Start the correction</button>
        </div>
      </Drawer>
    </div>
  );
}
