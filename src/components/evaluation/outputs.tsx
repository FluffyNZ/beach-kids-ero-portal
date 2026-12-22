"use client";

import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { ieDateTime } from "@/lib/evaluation/constants";
import { ERO_FIELDS, WHANAU_FIELDS, type EroSummary, type WhanauUpdate } from "@/lib/evaluation/outputs";
import type { IeOutput, IeRelease } from "@/lib/evaluation/types";
import { ieApproveOutput, ieRelease, ieSaveOutput, ieWithdrawRelease } from "@/lib/actions/evaluation";
import { Messages, TA, TI, panel, useRun } from "./ui";

type Props = {
  evaluationId: string;
  isMgmt: boolean;
  outputs: IeOutput[];
  releases: IeRelease[];
  whanauStart: WhanauUpdate;
  eroStart: EroSummary;
  sheetHref: string;
  summaryHref: string;
};

export function OutputsTab(p: Props) {
  const wh = p.outputs.filter((o) => o.kind === "whanau_update").slice(-1)[0] ?? null;
  const ero = p.outputs.filter((o) => o.kind === "ero_summary").slice(-1)[0] ?? null;
  return (
    <div className="flex flex-col gap-5">
      <section className={cn(panel, "flex flex-wrap items-center justify-between gap-3")} data-ie-out-sheet>
        <div>
          <h2 className="text-lg font-semibold">Discussion sheet for kaiako</h2>
          <p className="text-sm text-charcoal/70">One printable page: the question, three room prompts, two noticing questions and a whānau prompt.</p>
        </div>
        <Link className="btn-secondary min-h-[44px]" href={p.sheetHref} data-ie-sheet-open>Open printable sheet</Link>
      </section>
      <Editor kind="whanau_update" title="Whānau update" note="An editable draft from cleared content only. It stays a draft: nothing is sent or published from here." fields={WHANAU_FIELDS} start={p.whanauStart} out={wh} {...p} />
      <Editor kind="ero_summary" title="ERO summary" note="Prepared from reviewed material only. Preview it, approve the exact version, then choose where it goes." fields={ERO_FIELDS} start={p.eroStart} out={ero} {...p} />
    </div>
  );
}

function Editor(p: Props & { kind: "whanau_update" | "ero_summary"; title: string; note: string; fields: Array<{ key: string; label: string }>; start: Record<string, string>; out: IeOutput | null }) {
  const [content, setContent] = React.useState<Record<string, string>>(p.out?.content ?? {});
  const [interim, setInterim] = React.useState(p.out?.interim ?? false);
  const [started, setStarted] = React.useState(!!p.out);
  const changed = !!p.out && (JSON.stringify(content) !== JSON.stringify(p.out.content) || interim !== p.out.interim);
  const save = useRun();
  const act = useRun();
  const o = p.out;
  const releases = o ? p.releases.filter((r) => r.outputId === o.id) : [];
  return (
    <section className={cn(panel, "flex flex-col gap-3")} aria-label={p.title} data-ie-out={p.kind}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{p.title}</h2>
          <p className="text-sm text-charcoal/70">{p.note}</p>
        </div>
        {o && (
          <span className={cn("rounded-full px-3 py-1 text-xs font-semibold", o.status === "approved" && !changed ? "bg-status-readyBg text-[#2F6B4A]" : "bg-charcoal/[0.06]")} data-ie-out-status={o.status === "approved" && !changed ? "approved" : "draft"}>
            Version {o.version} · {o.status === "approved" && !changed ? `Approved by ${o.approvedBy}, ${ieDateTime(o.approvedAt)}` : "Draft"}
          </span>
        )}
      </div>
      {!started ? (
        <button type="button" className="btn-primary self-start min-h-[44px]" onClick={() => { setContent(p.start); setStarted(true); }} data-ie-out-start={p.kind}>
          {p.kind === "ero_summary" ? "Prepare ERO summary" : "Draft a whānau update"}
        </button>
      ) : (
        <>
          {p.kind === "ero_summary" && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={interim} onChange={(e) => setInterim(e.target.checked)} data-ie-interim /> Mark as an interim report</label>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            {p.fields.map((f) => (
              f.key === "focus" || f.key === "period" ? (
                <TI key={f.key} id={`o-${p.kind}-${f.key}`} label={f.label} value={content[f.key] ?? ""} onChange={(v) => setContent((x) => ({ ...x, [f.key]: v }))} />
              ) : (
                <TA key={f.key} id={`o-${p.kind}-${f.key}`} label={f.label} value={content[f.key] ?? ""} onChange={(v) => setContent((x) => ({ ...x, [f.key]: v }))} rows={3} />
              )
            ))}
          </div>
          {o?.status === "approved" && changed && <p className="text-sm font-medium text-charcoal" role="status" data-ie-needs-approval>You&apos;ve changed the approved wording. Saving makes a new version that needs approving again before it can be released.</p>}
          <Messages error={save.error ?? act.error} done={save.done ?? act.done} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={!!save.busy || (!!o && !changed)} onClick={() => save.run("s", () => ieSaveOutput({ evaluationId: p.evaluationId, ...(o ? { id: o.id, expectedVersion: o.version } : { kind: p.kind }), content, interim }), "Draft saved.")} data-ie-out-save={p.kind}>
              Save draft
            </button>
            {p.kind === "ero_summary" && o && <Link className="btn-secondary" href={p.summaryHref} data-ie-out-preview>Preview A4</Link>}
            {p.isMgmt && o && o.status !== "approved" && !changed && (
              <button type="button" className="btn-secondary" disabled={!!act.busy} onClick={() => act.run("a", () => ieApproveOutput(p.evaluationId, o.id, o.version), `Version ${o.version} approved.`)} data-ie-out-approve={p.kind}>
                Approve version {o.version}
              </button>
            )}
          </div>
          {p.kind === "ero_summary" && p.isMgmt && o && o.status === "approved" && !changed && <Release {...p} o={o} />}
          {releases.length > 0 && <Releases evaluationId={p.evaluationId} releases={releases} isMgmt={p.isMgmt} />}
        </>
      )}
    </section>
  );
}

function Release(p: Props & { o: IeOutput }) {
  const [dest, setDest] = React.useState<"evidence_library" | "audit_pack">("evidence_library");
  const [audience, setAudience] = React.useState("Management and ERO reviewers");
  const [sure, setSure] = React.useState(false);
  const { busy, error, done, run } = useRun();
  const already = p.releases.some((r) => r.outputId === p.o.id && r.outputVersion === p.o.version && r.destination === dest && !r.withdrawnAt);
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-[#FAF8F5] p-3" data-ie-release>
      <p className="text-sm font-semibold">Release version {p.o.version}</p>
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="sr-only">Where it goes</legend>
        <label className="flex min-h-[40px] items-center gap-2"><input type="radio" checked={dest === "evidence_library"} onChange={() => setDest("evidence_library")} data-ie-dest="evidence_library" /> Save approved summary to Evidence Library</label>
        <label className="flex min-h-[40px] items-center gap-2"><input type="radio" checked={dest === "audit_pack"} onChange={() => setDest("audit_pack")} data-ie-dest="audit_pack" /> Include in the Audit Pack</label>
      </fieldset>
      <TI id="rel-aud" label="Who will see it" value={audience} onChange={setAudience} maxLength={200} />
      <p className="text-sm text-charcoal/80" data-ie-release-preview>
        {dest === "evidence_library" ? "An A4 PDF of exactly this approved wording is added to the Evidence Library, where management can open it." : "This approved wording is listed in the Audit Pack for management."} Originals, drafts and names are never included. Withdrawing later stops future access, but a copy someone already downloaded can&apos;t be recalled.
      </p>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={sure} onChange={(e) => setSure(e.target.checked)} data-ie-release-sure /> I&apos;ve checked this exact version is de-identified and right for this audience.</label>
      <Messages error={error} done={done} />
      <button type="button" className="btn-primary self-start" disabled={!!busy || !sure || already} onClick={() => run("r", () => ieRelease(p.evaluationId, p.o.id, p.o.version, dest, audience), dest === "evidence_library" ? "Saved to the Evidence Library." : "Included in the Audit Pack.")} data-ie-release-go>
        {already ? "Already released there" : busy ? "Releasing…" : "Release"}
      </button>
    </div>
  );
}

function Releases({ evaluationId, releases, isMgmt }: { evaluationId: string; releases: IeRelease[]; isMgmt: boolean }) {
  const { busy, error, done, run } = useRun();
  return (
    <div className="flex flex-col gap-2" data-ie-releases>
      <p className="text-sm font-semibold">Releases</p>
      <ul className="flex flex-col gap-1 text-sm">
        {releases.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2" data-ie-release-row={r.destination}>
            <span>Version {r.outputVersion} · {r.destination === "evidence_library" ? "Evidence Library" : "Audit Pack"} · {r.audience} · {r.releasedBy}, {ieDateTime(r.releasedAt)}</span>
            {r.withdrawnAt ? <span className="text-charcoal/70">· Withdrawn {ieDateTime(r.withdrawnAt)}</span> : isMgmt && (
              <button type="button" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" disabled={!!busy} onClick={() => run("w", () => ieWithdrawRelease(evaluationId, r.id, "Withdrawn by management"), "Withdrawn. It's no longer available there.")} data-ie-release-withdraw>
                Withdraw
              </button>
            )}
          </li>
        ))}
      </ul>
      <Messages error={error} done={done} />
    </div>
  );
}
