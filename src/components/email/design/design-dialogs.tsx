"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Modal } from "@/components/ui/modal";
import {
  approveDesignDraft,
  reviewDesignDraft,
  saveDesignAsTemplate,
  sendDesignDraft,
  sendDesignTest,
  type Approval,
  type DesignReview,
  type PreviewTarget,
} from "@/lib/actions/email-design";
import { renderDesignEmail, fillDesign, SAMPLE_VALUES } from "@/lib/email-design/render";
import { birthdayForSchedule, scheduleDesignEmail } from "@/lib/actions/email-schedule";
import { ScheduleSendDialog } from "@/components/email/schedule-send";
import { photosIn, type Design } from "@/lib/email-design/model";
import { blockedText } from "@/lib/email-design/photo-words";
import { escapeHtml, richToText, sanitizeRichHtml } from "@/lib/email-design/sanitize";
import { TEMPLATE_GROUPS, tokenLabel } from "@/lib/email-format";
import type { EmailTemplateCategory } from "@/lib/types";
import { cn } from "@/lib/utils";
import { isPayParityKind } from "@/lib/pay-parity/email-values";

const fmtTime = (iso: string) =>
  new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Pacific/Auckland" }).format(new Date(iso));

/** The finished email with sample names — the same HTML the test and the
 * real email use. */
export function useSampleHtml(design: Design, subject: string, previewText: string, logoUrl: string, values: Record<string, string | null> | null = null) {
  return useMemo(() => {
    const f = fillDesign(design, subject, previewText, values ?? SAMPLE_VALUES);
    return renderDesignEmail(f.design, { subject: f.subject, previewText: f.previewText, logoUrl });
  }, [design, subject, previewText, logoUrl, values]);
}

type Choice = { key: string; label: string };

/** "Show it filled in for: Sample names / a recipient". */
function AsPicker({ choices, as, onAs }: { choices: Choice[]; as: string; onAs: (k: string) => void }) {
  if (choices.length <= 1) return null;
  return (
    <label className="flex items-center gap-1.5 text-xs text-charcoal/70">
      Filled in for
      <select className="h-8 max-w-[14rem] rounded-md border border-charcoal/15 bg-white px-1.5 text-xs text-charcoal" value={as} onChange={(e) => onAs(e.target.value)} data-preview-as>
        {choices.map((c) => (
          <option key={c.key} value={c.key}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function PreviewDialog({
  certificate = false,
  design,
  subject,
  previewText,
  logoUrl,
  senderName,
  onClose,
  choices = [],
  as = "sample",
  onAs = () => undefined,
  values = null,
  note,
}: {
  /** Said beside the screen sizes instead of "Sample names are shown…". */
  note?: string;
  certificate?: boolean;
  design: Design;
  subject: string;
  previewText: string;
  logoUrl: string;
  senderName: string;
  onClose: () => void;
  choices?: Choice[];
  as?: string;
  onAs?: (k: string) => void;
  values?: Record<string, string | null> | null;
}) {
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const frame = useRef<HTMLIFrameElement>(null);
  const [printReady, setPrintReady] = useState(false);
  const loading = as !== "sample" && !values;
  const html = useSampleHtml(design, subject, previewText, logoUrl, values);
  const filled = fillDesign(design, subject, previewText, values ?? SAMPLE_VALUES);
  // Only the preview frame is printed. This style never goes in the draft or email.
  const preview = certificate ? html.replace("</head>", `<style>
    @media print {
      @page { size: A4 portrait; margin: 10mm; }
      body { zoom: .8; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
      .ed-outer { padding: 0 !important; }
      .ed-pad > table > tbody > tr { break-inside: avoid; }
    }
  </style></head>`) : html;
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-charcoal/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Preview" data-preview>
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white px-4 py-2.5 shadow">
        <div className="flex items-center gap-1" role="group" aria-label="Screen size">
          {(["desktop", "phone"] as const).map((d) => (
            <button key={d} type="button" className={cn("rounded-full px-3 py-1.5 text-sm font-medium", device === d ? "bg-charcoal text-white" : "text-charcoal hover:bg-charcoal/5")} onClick={() => setDevice(d)} aria-pressed={device === d} data-preview-device={d}>
              {d === "desktop" ? "Desktop" : "Phone"}
            </button>
          ))}
        </div>
        {certificate ? (
          <>
            <span className="text-sm text-charcoal">For {choices[0]?.label ?? "this teacher"}</span>
            <button type="button" className="btn-secondary px-3 py-1.5" disabled={!printReady || loading || filled.missing.length > 0} onClick={() => frame.current?.contentWindow?.print()} data-print-renewal>
              Print / Save PDF
            </button>
          </>
        ) : choices.length > 1 ? (
          <AsPicker choices={choices} as={as} onAs={onAs} />
        ) : (
          <span className="hidden text-xs text-charcoal/60 sm:inline">{note ?? "Sample names are shown in place of each family's details."}</span>
        )}
        {loading && <span className="text-xs text-charcoal/60">Loading their details…</span>}
        {!loading && filled.missing.length > 0 && <span className="text-xs text-status-attention" data-preview-missing>Not on file: {filled.missing.map(tokenLabel).join(", ").toLowerCase()}</span>}
        <button type="button" className="btn-secondary px-3 py-1.5" onClick={onClose} data-close-preview>
          Close preview
        </button>
      </div>
      <div className="flex-1 overflow-auto p-4">
        <div className={cn("mx-auto overflow-hidden rounded-2xl bg-white shadow-cardHover", device === "phone" ? "w-[375px] max-w-full" : "w-[680px] max-w-full")}>
          <div className="border-b border-charcoal/10 px-4 py-3 text-sm" data-inbox-line>
            <span className="block font-semibold text-charcoal">{senderName}</span>
            <span className="block truncate text-charcoal">
              <span className="font-medium">{filled.subject || "(no subject)"}</span>
              {filled.previewText && <span className="text-charcoal/60"> — {filled.previewText}</span>}
            </span>
          </div>
          {(!certificate || !loading) && (
            <iframe ref={frame} title="Email preview" srcDoc={preview} onLoad={certificate ? () => setPrintReady(true) : undefined} className="block w-full border-0" style={{ height: "75vh" }} data-preview-frame={device} />
          )}
        </div>
      </div>
    </div>
  );
}

export function TestDialog({
  addresses,
  design,
  subject,
  previewText,
  recipientCount,
  onClose,
  choices = [],
  as = "sample",
  onAs = () => undefined,
  target = null,
  onTested,
  filledAs = null,
}: {
  /** The email already holds one family's details, so a test shows those. */
  filledAs?: string | null;
  addresses: string[];
  design: Design;
  subject: string;
  previewText: string;
  recipientCount: number;
  onClose: () => void;
  choices?: Choice[];
  as?: string;
  onAs?: (k: string) => void;
  target?: PreviewTarget | null;
  onTested?: (to: string) => void;
}) {
  const [to, setTo] = useState(addresses[0] ?? "");
  const [state, setState] = useState<{ busy: boolean; error: string | null; sent: string | null; figures?: "real" | "sample"; letter?: string | null }>({ busy: false, error: null, sent: null });
  const busy = useRef(false);
  const payParity = Boolean(target && isPayParityKind(target.reminderKind));
  const certificate = target?.reminderKind === "certificate_renewal";
  async function send() {
    if (busy.current) return;
    busy.current = true;
    setState({ busy: true, error: null, sent: null });
    const res = await sendDesignTest({ to, subject, previewText, design, as: target });
    busy.current = false;
    setState(res.success ? { busy: false, error: null, sent: res.to, figures: res.figures, letter: res.letter ?? null } : { busy: false, error: res.error, sent: null });
    if (res.success) onTested?.(res.to);
  }
  return (
    <Modal open onClose={() => (state.busy ? undefined : onClose())} title="Send test">
      <div className="flex flex-col gap-4 text-sm text-charcoal" data-test-dialog>
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">Send test to</span>
          {certificate ? (
            <select className="input" value={to} disabled={addresses.length < 2} onChange={(e) => setTo(e.target.value)}>
              {!addresses.length && <option value="">No authorised test address available</option>}
              {addresses.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          ) : (
            <>
              <input className="input" list="design-test-addresses" value={to} onChange={(e) => setTo(e.target.value)} inputMode="email" />
              <datalist id="design-test-addresses">
                {addresses.map((a) => (
                  <option key={a} value={a} />
                ))}
              </datalist>
            </>
          )}
        </label>
        <p className="rounded-xl bg-lilac-50 px-3 py-2" data-test-destination>
          This test goes <strong>only to {to || "…"}</strong>.{" "}
          {recipientCount > 0 ? `The ${recipientCount === 1 ? "1 recipient" : `${recipientCount} recipients`} on this draft won't get anything.` : ""}{" "}
          {filledAs ? `It shows the email exactly as ${filledAs} would get it` : target ? `It's filled in as ${choices.find((c) => c.key === as)?.label ?? "the recipient"} would see it` : "It uses sample names (Sample Parent, Sample Child, Sample Room)"}, has &quot;[Test]&quot; in front of the subject, and doesn&apos;t save, approve or send the real email.
        </p>
        {payParity && (
          <p className="rounded-xl bg-lilac-50 px-3 py-2" data-test-pay-parity>
            Pay figures: a test to <strong>your own inbox</strong> uses their real hours and step, with their step letter attached when there is one. A test to any other address uses made-up figures (Sample Teacher), so pay details only go to you.
          </p>
        )}
        <AsPicker choices={choices} as={as} onAs={onAs} />
        {certificate ? (
          <p className="text-xs text-charcoal/70">This reminder can only be tested in your own inbox. No PDF is attached.</p>
        ) : addresses.length > 0 && <p className="text-xs text-charcoal/60">Tests can go to Earlydesk account emails and approved test addresses only.</p>}
        {state.error && (
          <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2">
            {state.error}
          </p>
        )}
        {state.sent && (
          <p role="status" className="rounded-xl border border-status-ready/30 bg-status-readyBg px-3 py-2" data-test-sent>
            Test sent to {state.sent}
            {state.figures === "real" ? " with their real figures" : state.figures === "sample" ? " with made-up figures" : ""}
            {state.letter ? `, with the letter attached (${state.letter})` : ""}. {certificate ? "The teacher wasn’t emailed." : "No families were emailed."}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" disabled={state.busy} onClick={onClose}>
            {state.sent ? "Done" : "Cancel"}
          </button>
          <button type="button" className="btn-primary" disabled={state.busy || !to.trim()} onClick={() => void send()} data-send-test>
            {state.busy ? "Sending…" : state.sent ? "Send again" : "Send test"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function TemplateDialog({
  design,
  subject,
  previewText,
  onClose,
  onSaved,
  childName = null,
}: {
  design: Design;
  subject: string;
  previewText: string;
  onClose: () => void;
  onSaved: (name: string) => void;
  /** The child this draft is about: their name shouldn't be typed into a template. */
  childName?: string | null;
}) {
  const photoCount = photosIn(design).filter((p) => p.photo.src && p.photo.people.status !== "none").length;
  const words = useMemo(
    () =>
      [subject, previewText, ...design.blocks.flatMap((b) => (b.type === "heading" || b.type === "text" ? [b.html] : b.type === "banner" ? [b.kicker, b.title] : b.type === "button" ? [b.label] : b.type === "handbook" ? [b.title, b.html, b.label, b.fallback] : b.type === "hours" ? [b.title, b.note, b.noteBold, ...b.rows.flatMap((r) => [r.when, r.hours])].map(escapeHtml) : []))]
        .map((h) => richToText(sanitizeRichHtml(h)))
        .join(" "),
    [design, subject, previewText]
  );
  const namedChild = childName && childName.length > 1 && new RegExp(`(^|[^\\p{L}])${childName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}])`, "iu").test(words) ? childName : null;
  const [name, setName] = useState(design.firstVisit ? "First visit invitation copy" : subject.trim());
  const [group, setGroup] = useState<EmailTemplateCategory>("everyday");
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  return (
    <Modal open onClose={() => (state.busy ? undefined : onClose())} title="Save as template">
      <div className="flex flex-col gap-4 text-sm text-charcoal" data-template-dialog>
        <p>Saves this design (subject, preview text, sections and banner artwork) as a new template. Recipients and approval aren&apos;t saved, and later changes to this draft won&apos;t change the template.</p>
        {photoCount > 0 && (
          <p className="rounded-xl bg-lilac-50 px-3 py-2" data-template-photos-note>
            Photos of children aren&apos;t kept in templates: {photoCount === 1 ? "that spot is" : `those ${photoCount} spots are`} left empty, ready for each email.
          </p>
        )}
        {namedChild && (
          <p role="alert" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-3 py-2" data-template-name-warning>
            This mentions {namedChild} by name. A template is used for every family: change it to the Child&apos;s first name field (+ Field) before saving, or it will say {namedChild} to everyone.
          </p>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">Template name</span>
          <input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} id="design-template-name" />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">Group</span>
          <select className="input" value={group} onChange={(e) => setGroup(e.target.value as EmailTemplateCategory)}>
            {TEMPLATE_GROUPS.map((g) => (
              <option key={g.key} value={g.key}>
                {g.label}
              </option>
            ))}
          </select>
        </label>
        {state.error && (
          <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2">
            {state.error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" disabled={state.busy} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={state.busy}
            data-save-design-template
            onClick={async () => {
              setState({ busy: true, error: null });
              const res = await saveDesignAsTemplate({ label: name, category: group, subject, previewText, design });
              if (!res.success) return setState({ busy: false, error: res.error });
              onSaved(name.trim());
            }}
          >
            {state.busy ? "Saving…" : "Save template"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Review, approve and send. Sends in small groups so a long list doesn't
 * time out; each family gets their own copy. */
export function ReviewDialog({
  leadId,
  fingerprint,
  saved,
  approval,
  recipientCount,
  onApproved,
  onClose,
  onSent,
  subject = "",
  birthday = null,
  childName = null,
  scheduledAt = null,
  testedTo = null,
  onScheduled,
  details = null,
}: {
  /** Who it goes to, who it's from and where replies go. */
  details?: React.ReactNode;
  leadId: string;
  fingerprint: string;
  saved: boolean;
  approval: Approval;
  recipientCount: number;
  onApproved: (a: NonNullable<Approval>) => void;
  onClose: () => void;
  onSent: (result: { sent: number; failed: Array<{ email: string; error: string }> }) => void;
  subject?: string;
  /** A birthday reminder's date: 8:00am that day is suggested first. */
  birthday?: string | null;
  childName?: string | null;
  scheduledAt?: string | null;
  testedTo?: string | null;
  onScheduled?: (s: { at: string; label: string }) => void;
}) {
  const [scheduling, setScheduling] = useState(false);
  const [review, setReview] = useState<DesignReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmPhotos, setConfirmPhotos] = useState(false);
  const [busy, setBusy] = useState<null | "approve" | "send">(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  // Which approval the latest review was checked against, and a counter to check again.
  const [reviewedFor, setReviewedFor] = useState<string | null | undefined>(undefined);
  const [recheck, setRecheck] = useState(0);
  useEffect(() => {
    let live = true;
    const asked = approval?.hash ?? null;
    reviewDesignDraft(leadId).then((r) => {
      if (!live) return;
      if (r.success) {
        setReview(r.review);
        setReviewedFor(asked);
      } else setError(r.error);
    });
    return () => {
      live = false;
    };
  }, [leadId, approval?.hash, recheck]);

  // Approved only when this screen AND the saved email agree. If the saved
  // email no longer matches the approval, say so and offer Approve again,
  // rather than showing "Approved" with a send that's refused.
  const serverAgrees = !review || reviewedFor !== (approval?.hash ?? null) || Boolean(review.approval && approval && review.approval.hash === approval.hash);
  const approved = Boolean(approval && approval.hash === fingerprint && serverAgrees);
  const missing = review?.recipients.filter((r) => r.missing.length) ?? [];
  const blockers = [
    ...(review?.problems ?? []),
    ...(review?.photos.blocked.map((b) => blockedText(b, review.photos.use ?? "newsletter")) ?? []),
    ...(missing.length ? [`${missing.length === 1 ? "1 recipient is" : `${missing.length} recipients are`} missing details: ${missing.slice(0, 3).map((m) => `${m.name ?? m.email} (${m.missing.map(tokenLabel).join(", ").toLowerCase()})`).join("; ")}.`] : []),
  ];
  const needsPhotoCheck = (review?.photos.unknown.length ?? 0) > 0;
  const canSend = Boolean(review) && saved && approved && blockers.length === 0 && (!needsPhotoCheck || confirmPhotos);

  async function approve() {
    setBusy("approve");
    setError(null);
    const res = await approveDesignDraft(leadId, fingerprint);
    setBusy(null);
    if (!res.success) return setError(res.error);
    onApproved(res.approval);
    // Check the saved email again (the approval may have the same fingerprint as before).
    setRecheck((n) => n + 1);
  }

  async function send() {
    if (!review || !approval) return;
    setBusy("send");
    setError(null);
    const ids = review.recipients.map((r) => r.id);
    let sent = 0;
    const failed: Array<{ email: string; error: string }> = [];
    setProgress({ done: 0, total: ids.length });
    for (let i = 0; i < ids.length; i += 5) {
      const chunk = ids.slice(i, i + 5);
      const res = await sendDesignDraft({ leadId, ids: chunk, approvedHash: approval.hash, photosConfirmed: confirmPhotos });
      if (!res.success) {
        if (sent === 0) {
          setError(/changed since it was approved/i.test(res.error) ? "The saved email doesn't match what was approved. Approve it again, then send." : res.error);
          // A refused send may have cleared the approval (e.g. pay parity
          // figures changed): check the saved email again so the box shows
          // what's true and Approve is offered straight away.
          setRecheck((n) => n + 1);
        }
        // Whatever hasn't gone stays a draft; say why.
        else failed.push(...ids.slice(i).map(() => ({ email: "", error: res.error })).slice(0, 1).map((f) => ({ ...f, email: `${ids.length - i} not sent` })));
        break;
      }
      sent += res.sent.length;
      failed.push(...res.failed.map((f) => ({ email: f.email, error: f.error })));
      setProgress({ done: Math.min(ids.length, i + chunk.length), total: ids.length });
    }
    setBusy(null);
    if (sent > 0 || failed.length) onSent({ sent, failed });
  }

  if (scheduling && approval) {
    return (
      <ScheduleSendDialog
        title={scheduledAt ? "Change when it sends" : "Schedule send"}
        current={scheduledAt}
        birthday={birthday}
        childName={childName}
        findBirthday={recipientCount === 1 ? () => birthdayForSchedule(leadId) : undefined}
        summary={
          <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1">
            <dt className="text-charcoal/70">To</dt>
            <dd>{review?.recipients.length === 1 ? `${review.recipients[0].name ?? ""} <${review.recipients[0].email}>` : `${recipientCount} recipients, each their own copy`}</dd>
            <dt className="text-charcoal/70">Subject</dt>
            <dd className="font-medium">{review?.recipients[0]?.subject || subject || "(no subject)"}</dd>
            <dt className="text-charcoal/70">Approved</dt>
            <dd>
              By {approval.byName ?? "you"}, {fmtTime(approval.at)}
            </dd>
            <dt className="text-charcoal/70">Tested</dt>
            <dd>{testedTo ? `Yes, to ${testedTo}` : "Not in this session: use Send test first if you'd like to check it"}</dd>
          </dl>
        }
        onSchedule={async (date, time) => {
          const res = await scheduleDesignEmail({ leadId, approvedHash: approval.hash, photosConfirmed: confirmPhotos, date, time });
          return res.success ? { success: true, label: res.label, at: res.at } : res;
        }}
        onClose={(done) => {
          setScheduling(false);
          if (done) onScheduled?.(done);
        }}
      />
    );
  }

  return (
    <Modal open onClose={() => (busy ? undefined : onClose())} title="Review and send" size="lg">
      <div className="flex flex-col gap-4 text-sm text-charcoal" data-review-dialog>
        {!saved && <p className="rounded-xl bg-status-attentionBg px-3 py-2">Saving your latest changes…</p>}
        {!review && !error && <p>Checking the email…</p>}
        {review && (
          <>
            {details}
            {!details && <p>
              Goes to <strong>{recipientCount === 1 ? "1 recipient" : `${recipientCount} recipients`}</strong>, each with their own copy and their own names filled in.
            </p>}
            {blockers.length > 0 && (
              <ul className="list-disc rounded-xl border border-status-action/40 bg-status-actionBg py-2 pl-8 pr-3" data-review-blockers>
                {blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            )}
            <div className="rounded-xl border border-charcoal/10 px-3 py-2.5" data-approval>
              <span className="block font-medium">Approval</span>
              {approved && approval ? (
                <span className="text-status-ready">
                  Approved by {approval.byName ?? "someone"} on {fmtTime(approval.at)}. Any change to the content or recipients will need approving again.
                </span>
              ) : (
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-charcoal/80">{approval ? "Changed since it was approved. Approve it again before sending." : "Not approved yet. The email can't be sent until it is."}</span>
                  <button type="button" className="btn-secondary px-3 py-1.5" disabled={!saved || busy !== null || (review.problems.length > 0)} onClick={() => void approve()} data-approve>
                    {busy === "approve" ? "Approving…" : "Approve"}
                  </button>
                </span>
              )}
            </div>
            {needsPhotoCheck && (
              <label className="flex items-start gap-2 rounded-xl border border-status-attention/40 bg-status-attentionBg px-3 py-2.5" data-photo-confirm>
                <input type="checkbox" className="mt-1 accent-charcoal" checked={confirmPhotos} onChange={(e) => setConfirmPhotos(e.target.checked)} />
                <span>
                  Earlydesk doesn&apos;t know who is in photo{review.photos.unknown.length === 1 ? "" : "s"} {review.photos.unknown.join(", ")}. I&apos;ve checked that every child who can be identified has permission for images in {review.photos.use === "notices" ? "centre notices" : "whānau newsletters"}.
                </span>
              </label>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2">
            {error}
          </p>
        )}
        {progress && busy === "send" && (
          <p role="status">
            Sending… {progress.done} of {progress.total}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" disabled={busy !== null} onClick={onClose}>
            Back to editing
          </button>
          {onScheduled && (
            <button type="button" className="btn-secondary" disabled={!canSend || busy !== null} onClick={() => setScheduling(true)} data-open-schedule>
              {scheduledAt ? "Change time…" : "Schedule send…"}
            </button>
          )}
          <button type="button" className="btn-primary" disabled={!canSend || busy !== null} onClick={() => void send()} data-send-real>
            {busy === "send" ? "Sending…" : `Send now to ${recipientCount === 1 ? "1 recipient" : `${recipientCount} recipients`}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function SentPanel({ result }: { result: { sent: number; failed: Array<{ email: string; error: string }> } }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl border border-charcoal/10 bg-white p-6" data-sent-panel>
      <h2 className="text-lg font-semibold text-charcoal">{result.sent === 1 ? "1 email sent" : `${result.sent} emails sent`}</h2>
      {result.failed.length > 0 && (
        <div className="text-sm text-charcoal">
          <p className="font-medium text-status-action">{result.failed.length} didn&apos;t send:</p>
          <ul className="list-disc pl-5">
            {result.failed.map((f) => (
              <li key={f.email}>
                {f.email}: {f.error}
              </li>
            ))}
          </ul>
          <p className="mt-1">They&apos;re still in Drafts to fix and send again.</p>
        </div>
      )}
      <div className="flex gap-2">
        <Link href="/email/history" className="btn-secondary">
          Email history
        </Link>
        <Link href="/email" className="btn-primary">
          Back to Email
        </Link>
      </div>
    </div>
  );
}
