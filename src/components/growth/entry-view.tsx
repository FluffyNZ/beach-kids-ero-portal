"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addReply, openGrowthFile, setWorkArchived, stopSharing } from "@/lib/actions/growth";
import { AudienceChip, Avatar } from "@/components/growth/bits";
import { BookOpenIcon, CapIcon, DocumentIcon, EditIcon, ExternalLinkIcon, PlusIcon, SendIcon, TargetIcon } from "@/components/icons";
import { CheckinForm } from "@/components/growth/checkin-form";
import { Drawer } from "@/components/ui/drawer";
import { ATTENDANCE, WORK_TYPE_LABEL, firstName, labelOf, nameList, nzDateLong, nzDateShort, standardLabel, strandLabel } from "@/lib/growth/constants";
import type { EntryDetail } from "@/lib/data/growth";
import { cn } from "@/lib/utils";

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(16).padStart(8, "0")}-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, "0")}`);

/** One piece of work and its thread, as the person looking may see it. */
export function EntryView({
  detail,
  viewer,
  backHref,
  backLabel,
  editHref,
  basePath,
  today,
  layout = "page",
}: {
  detail: EntryDetail;
  viewer: { profileId: string; name: string; staffId: string | null };
  backHref: string;
  backLabel: string;
  editHref: string | null;
  /** This entry's page; ?v=N shows an earlier shared version. */
  basePath: string;
  today: string;
  layout?: "page" | "pane";
}) {
  const router = useRouter();
  const versionHref = (n: number | null) => (n ? `${basePath}?v=${n}` : basePath);
  const e = detail.entry;
  const isSubject = viewer.staffId === detail.staff.id;
  const subjectFirst = firstName(detail.staff.name);
  const authorFirst = firstName(detail.authorName);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [key, setKey] = useState(newKey);
  const [planning, setPlanning] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const myCaps = detail.people.find((p) => p.profileId === viewer.profileId)?.capabilities ?? [];
  const canPlan = (myCaps.includes("coach") || myCaps.includes("mentor") || myCaps.includes("work")) && !isSubject && detail.cycle?.status === "open";

  const readers = [
    ...(detail.audience.subject ? [subjectFirst] : []),
    ...detail.audience.people.map((p) => firstName(p.name)),
  ];
  const chip = detail.status === "draft" ? "Only me" : nameList([...new Set([authorFirst, ...readers])]);

  const replyKind = isSubject ? "follow_up" : detail.mine ? "reply" : "feedback";
  const replyLabel = isSubject ? "Add a follow-up" : detail.mine ? "Add to the thread" : `Reply to ${detail.mine ? subjectFirst : authorFirst}`;
  const replyVisible = nameList([...new Set([authorFirst, ...readers].filter((n) => n !== firstName(viewer.name)))]);

  async function send() {
    setError(null);
    if (!reply.trim()) return setError("Write something first.");
    setBusy(true);
    const res = await addReply(e.id, replyKind, reply, key);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setReply("");
    setKey(newKey());
    setNotice(replyKind === "feedback" ? "Feedback shared." : "Added.");
    router.refresh();
  }

  async function openFile() {
    if (!e.file_path) return;
    const res = await openGrowthFile(e.file_path);
    if (!res.ok) return setError(res.error);
    window.open(res.url, "_blank", "noopener,noreferrer");
  }

  const section = (label: string, text: string | null, data: string) =>
    text ? (
      <div data-field={data}>
        <h3 className="text-[1.05rem] font-semibold text-charcoal">{label}</h3>
        <p className="mt-1.5 whitespace-pre-line text-[1.02rem] leading-relaxed text-charcoal/90">{text}</p>
      </div>
    ) : null;

  const isObservation = e.work_type === "observation";
  const triedLabel = isObservation ? `What ${authorFirst} noticed` : `What ${detail.mine && !isSubject ? "I" : subjectFirst} tried`;

  return (
    <article className={cn("flex flex-col gap-6", layout === "page" && "rounded-[1.25rem] border border-charcoal/10 bg-white px-5 py-6 sm:px-9 sm:py-8")} data-entry={e.id}>
      {layout === "page" && (
        <Link href={backHref} className="inline-flex min-h-[44px] items-center gap-2 self-start font-semibold text-lilac-700 hover:underline" data-entry-back>
          ← {backLabel}
        </Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[1.65rem] font-semibold leading-tight tracking-tight text-charcoal" data-entry-title>{e.title}</h2>
          <p className="mt-1.5 text-charcoal/65">
            {[detail.mine && !isSubject && e.author_id === viewer.profileId && detail.staff.id !== viewer.staffId ? detail.staff.name : null, nzDateLong(e.work_date), WORK_TYPE_LABEL[e.work_type] ?? "Work", detail.mine ? null : `By ${detail.authorName}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <AudienceChip label={chip} />
      </div>

      {detail.viewingVersion && detail.versions.length > 1 && (
        <p className="rounded-xl bg-charcoal/[0.04] px-4 py-2.5 text-sm text-charcoal/75" data-version-note>
          Version {detail.viewingVersion} of {detail.versions.length}, shared {nzDateShort(detail.versions.find((v) => v.version === detail.viewingVersion)?.sharedAt)}.
          {detail.viewingVersion !== detail.versions[0].version && (
            <>
              {" "}
              <Link href={versionHref(null)} className="font-semibold text-lilac-700 hover:underline">See the latest</Link>
            </>
          )}
        </p>
      )}
      {detail.archived && <p className="rounded-xl bg-status-attentionBg px-4 py-2.5 text-sm text-charcoal" data-archived-note>Archived. Only you can see it until you restore it.</p>}
      {detail.status === "draft" && detail.mine && <p className="rounded-xl bg-lilac-50 px-4 py-2.5 text-sm text-charcoal" data-draft-note>Draft. Only you can see it.</p>}

      <div className="flex flex-col gap-5 border-t border-charcoal/10 pt-5">
        {section(triedLabel, e.tried, "tried")}
        {section(isObservation ? "What tamariki did" : `What tamariki showed`, e.tamariki, "tamariki")}
        {section(isObservation ? "What we could try next" : "What's next", e.next_try, "next")}
        {section(`What ${subjectFirst} contributed`, e.contribution, "contribution")}
        {(e.provider || e.hours || e.attendance) && (
          <p className="text-charcoal/80" data-field="learning">
            {[e.provider, e.hours ? `${e.hours} hours` : null, e.attendance ? labelOf(ATTENDANCE, e.attendance) : null].filter(Boolean).join(" · ")}
          </p>
        )}
        {e.file_name && (
          <button type="button" onClick={() => void openFile()} className="flex items-center gap-3 rounded-2xl border border-charcoal/10 px-4 py-3 text-left hover:border-lilac-400" data-open-file>
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FBEFD9] text-[#9A6412]"><DocumentIcon className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold text-charcoal">{e.file_name}</span>
              <span className="block text-sm text-charcoal/60">{(e.file_type ?? "").toUpperCase()} · opens for a minute</span>
            </span>
          </button>
        )}
        {e.link_url && (
          <a href={e.link_url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-2 self-start font-semibold text-lilac-700 hover:underline" data-open-link>
            <ExternalLinkIcon className="h-4 w-4" />
            Open the linked original
          </a>
        )}
        {e.source_label && (
          <p className="rounded-xl bg-charcoal/[0.04] px-4 py-3 text-sm text-charcoal/80" data-source>
            Linked to <span className="font-semibold">{e.source_label}</span>. The original keeps its own access settings.
            {e.source_kind === "growth_entry" && e.source_id ? (
              <>
                {" "}
                <Link href={basePath.replace(e.id, e.source_id)} className="font-semibold text-lilac-700 hover:underline">Open it</Link> if you can see it.
              </>
            ) : null}
          </p>
        )}
        {(e.strands.length > 0 || e.standards.length > 0 || e.goal_text || e.goal_id) && (
          <div className="flex flex-wrap gap-2" data-tags>
            {e.strands.map((s) => (
              <span key={s} className="inline-flex items-center gap-1.5 rounded-full bg-status-readyBg px-3 py-1.5 text-sm font-semibold text-[#2F6B4A]">
                <BookOpenIcon className="h-4 w-4" />
                {strandLabel(s)}
              </span>
            ))}
            {e.standards.map((n) => (
              <span key={n} className="inline-flex items-center gap-1.5 rounded-full bg-lilac-50 px-3 py-1.5 text-sm font-semibold text-lilac-700">
                <CapIcon className="h-4 w-4" />
                {standardLabel(n)}
              </span>
            ))}
            {e.goal_text && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-charcoal/[0.05] px-3 py-1.5 text-sm text-charcoal">
                <TargetIcon className="h-4 w-4" />
                {e.goal_text}
              </span>
            )}
          </div>
        )}
      </div>

      {detail.replies.length > 0 && (
        <ol className="flex flex-col gap-3 border-t border-charcoal/10 pt-5" data-thread>
          {detail.replies.map((r) => (
            <li key={r.id} className={cn("rounded-2xl px-5 py-4", r.authorId === e.author_id ? "bg-charcoal/[0.03]" : "bg-lilac-50")} data-reply={r.kind}>
              <div className="flex items-center gap-3">
                <Avatar name={r.authorName} size="sm" />
                <div>
                  <p className="font-semibold text-charcoal">{r.authorName}</p>
                  <p className="text-sm text-charcoal/60">{[r.authorTitle, r.kind === "follow_up" ? "Follow-up" : null, nzDateShort(r.createdAt.slice(0, 10), false)].filter(Boolean).join(" · ")}</p>
                </div>
              </div>
              <p className="mt-3 whitespace-pre-line text-[1.02rem] leading-relaxed text-charcoal/90">{r.body}</p>
              {r.link && (
                <a href={r.link} target="_blank" rel="noopener noreferrer nofollow" className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-lilac-700 hover:underline">
                  <ExternalLinkIcon className="h-4 w-4" /> Linked
                </a>
              )}
            </li>
          ))}
        </ol>
      )}

      {notice && <p role="status" className="rounded-xl bg-status-readyBg px-4 py-2.5 text-sm text-charcoal" data-entry-notice>{notice}</p>}
      {error && <p role="alert" className="rounded-xl bg-status-actionBg px-4 py-2.5 text-sm text-charcoal" data-entry-error>{error}</p>}

      {detail.canReply && !detail.viewingVersion || (detail.canReply && detail.viewingVersion === detail.versions[0]?.version) ? (
        <div className="flex flex-col gap-3 border-t border-charcoal/10 pt-5" data-reply-box>
          <label htmlFor={`reply-${e.id}`} className="text-[1.05rem] font-semibold text-charcoal">{replyLabel}</label>
          <textarea id={`reply-${e.id}`} className="input min-h-[96px] text-[1rem]" maxLength={4000} value={reply} onChange={(ev) => setReply(ev.target.value)} data-reply-text />
          <div className="flex flex-wrap items-center justify-end gap-3">
            <span className="mr-auto text-sm text-charcoal/60">{replyVisible ? `Visible to ${replyVisible}.` : "Visible to the people this is shared with."}</span>
            {canPlan && (
              <button type="button" className="btn-secondary min-h-[48px]" onClick={() => setPlanning(true)} data-plan-checkin>
                Plan a check-in
              </button>
            )}
            <button type="button" className="btn-primary min-h-[48px]" disabled={busy} onClick={() => void send()} data-send-reply>
              {replyKind === "follow_up" ? <PlusIcon className="h-4 w-4" /> : <SendIcon className="h-4 w-4" />}
              {busy ? "Sending…" : replyKind === "feedback" ? "Share feedback" : replyKind === "follow_up" ? "Add a follow-up" : "Add"}
            </button>
          </div>
        </div>
      ) : detail.status === "shared" && detail.cycle?.status === "closed" ? (
        <p className="border-t border-charcoal/10 pt-4 text-sm text-charcoal/65">This cycle is closed, so the thread is read-only.</p>
      ) : null}

      {detail.mine && (
        <div className="flex flex-wrap items-center gap-2 border-t border-charcoal/10 pt-4" data-author-actions>
          {detail.canEdit && editHref && (
            <Link href={editHref} className="btn-secondary min-h-[44px]" data-edit-entry>
              <EditIcon className="h-4 w-4" />
              {detail.status === "draft" ? "Edit or share" : "Edit or change who"}
            </Link>
          )}
          {detail.status === "shared" && detail.cycle?.status === "open" && !detail.archived && (detail.audience.people.length > 0 || detail.audience.subject) &&
            (confirmStop ? (
              <span className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-charcoal/75">Stop sharing with everyone? Replies already written stay in the thread.</span>
                <button type="button" className="btn-danger min-h-[40px]" onClick={async () => { const r = await stopSharing(e.id); if (!r.ok) setError(r.error); setConfirmStop(false); router.refresh(); }} data-stop-confirm>Stop sharing</button>
                <button type="button" className="btn-ghost min-h-[40px]" onClick={() => setConfirmStop(false)}>Keep</button>
              </span>
            ) : (
              <button type="button" className="btn-ghost min-h-[44px]" onClick={() => setConfirmStop(true)} data-stop-sharing>Stop sharing</button>
            ))}
          {detail.cycle?.status === "open" && (
            <button
              type="button"
              className="btn-ghost min-h-[44px]"
              onClick={async () => {
                const r = await setWorkArchived(e.id, !detail.archived);
                if (!r.ok) return setError(r.error);
                setNotice(detail.archived ? "Restored." : "Archived. You can restore it while the cycle is open.");
                router.refresh();
              }}
              data-archive
            >
              {detail.archived ? "Restore" : "Archive"}
            </button>
          )}
        </div>
      )}

      {detail.versions.length > 1 && (
        <details className="border-t border-charcoal/10 pt-4" data-history>
          <summary className="cursor-pointer text-sm font-semibold text-charcoal">History of corrections ({detail.versions.length} versions)</summary>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {detail.versions.map((v) => (
              <li key={v.version}>
                <Link href={versionHref(v.version)} className="text-lilac-700 hover:underline">Version {v.version}</Link>
                <span className="text-charcoal/60"> · shared {nzDateShort(v.sharedAt.slice(0, 10))} by {v.sharedBy}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <Drawer open={planning} onRequestClose={() => setPlanning(false)} title="Plan a check-in" description={`With ${detail.staff.name}`}>
        {planning && detail.cycle && (
          <CheckinForm staffId={detail.staff.id} staffName={detail.staff.name} cycleId={detail.cycle.id} me={viewer.profileId} people={detail.people} existing={null} today={today} entryId={e.id} onDone={() => { setPlanning(false); setNotice("Check-in planned."); router.refresh(); }} />
        )}
      </Drawer>
    </article>
  );
}
