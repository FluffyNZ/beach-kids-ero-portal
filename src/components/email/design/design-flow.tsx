"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Drawer } from "@/components/ui/drawer";
import { RecipientPicker, type MissingEntry, type Recipient } from "@/components/email/recipient-picker";
import { DesignCanvas, type PhotoSide } from "@/components/email/design/design-canvas";
import { CropDialog, uploadPhotoFile } from "@/components/email/design/design-photo";
import { PreviewDialog, ReviewDialog, SentPanel, TemplateDialog, TestDialog } from "@/components/email/design/design-dialogs";
import { ChildPhotoDialog, ChildRecordPhotos } from "@/components/email/design/child-photos";
import { FirstVisitPanel, type FirstVisitSetup } from "@/components/email/design/first-visit-panel";
import { firstVisitLinksNow } from "@/lib/actions/first-visit";
import { firstVisitDefaults, visitTimes, visitWho, withVisitTimes, type FirstVisitOptions } from "@/lib/email-design/first-visit";
import { PhotoPickerDialog } from "@/components/photos/photo-picker";
import { ScheduledBar } from "@/components/email/schedule-send";
import { cancelScheduledEmail } from "@/lib/actions/email-schedule";
import { designPreviewValues, remakeDraftLetter, saveDesignDraft, updateDesignTemplate, type Approval, type DesignReminder, type PreviewTarget } from "@/lib/actions/email-design";
import { clearPhotos, cloneDesign, contentFingerprint, designPhotoUse, isFirstVisit, normalizeDesign, photoAt, photosIn, withPhoto, type Block, type Design, type Photo } from "@/lib/email-design/model";
import type { RecipientDirectory } from "@/lib/data/email-hub";
import { cn } from "@/lib/utils";
import { CERTIFICATE_KEY } from "@/lib/certificates/constants";

export type DesignInitial = {
  batchIds: string[];
  recipients: Recipient[];
  subject: string;
  previewText: string;
  design: Design;
  templateKey: string | null;
  templateLabel: string | null;
  savedAt: string | null;
  approval: Approval;
  failedNote: string | null;
  feesRefreshed?: boolean;
  /** The birthday (welcome, farewell) reminder this email is for. */
  reminder?: DesignReminder | null;
  /** "template": editing a design template itself (no recipients, no sending). */
  mode?: "draft" | "template";
  notice?: string | null;
  /** Already scheduled to send (0110). */
  scheduled?: { at: string; byName: string | null } | null;
  /** Teacher-specific emails: only their own address, with no recipient picker. */
  lockRecipients?: string | null;
  /** Pay parity (0122): an attachment that goes with it (the step letter). */
  attachmentNote?: { name: string; href: string } | null;
  /** Photos (stage 4): this login can choose from the Photos gallery. */
  photosAvailable?: boolean;
  /** First visit invitation (p206): its links, names and starting wording. */
  firstVisit?: (FirstVisitSetup & { baseDesign: Design }) | null;
};

const TRIO_ASPECT = 3 / 4;

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error" | "needs_recipients";

const LOGO_PATH = "/brand/beach-kids-logo-email.png";
const UNDO_LIMIT = 60;
const fmtTime = (iso: string) => new Intl.DateTimeFormat("en-NZ", { hour: "numeric", minute: "2-digit", timeZone: "Pacific/Auckland" }).format(new Date(iso));

/** What changed when a link was checked again, in a sentence. */
function linkNotice(was: { enrol: string; handbook: string }, now: { enrol: string; handbook: string }): string {
  const parts: string[] = [];
  if (was.handbook !== now.handbook) parts.push(now.handbook ? "The whānau handbook link was updated." : "The whānau handbook isn't published right now, so that section is left out.");
  if (was.enrol !== now.enrol) parts.push(now.enrol ? "The enrolment form link was updated." : "The enrolment form link has been removed.");
  return `${parts.join(" ")} Check the email before you approve it.`;
}

export function DesignFlow({
  directory,
  sender,
  testAddresses,
  initial,
}: {
  directory: RecipientDirectory;
  sender: { from: string; testSender: boolean; configured: boolean };
  testAddresses: string[];
  initial: DesignInitial;
}) {
  const router = useRouter();
  const certificate = initial.templateKey === CERTIFICATE_KEY;
  const lockRecipients = certificate ? "Only the teacher’s own address" : initial.lockRecipients;
  const [recipients, setRecipients] = useState<Recipient[]>(initial.recipients);
  const [missing, setMissing] = useState<MissingEntry[]>([]);
  const [subject, setSubject] = useState(initial.subject);
  const [previewText, setPreviewText] = useState(initial.previewText);
  const [design, setDesignState] = useState<Design>(initial.design);
  const [past, setPast] = useState<Design[]>([]);
  const [future, setFuture] = useState<Design[]>([]);
  const editSnapshot = useRef<Design | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rows, setRows] = useState<Array<{ id: string; email: string }>>(() => initial.batchIds.map((id, i) => ({ id, email: initial.recipients[i]?.email ?? "" })));
  const [save, setSave] = useState<SaveState>(initial.feesRefreshed ? "dirty" : initial.mode === "template" || initial.batchIds.length ? "saved" : initial.firstVisit && initial.recipients.length ? "idle" : initial.recipients.length ? "dirty" : "needs_recipients");
  const [savedAt, setSavedAt] = useState<string | null>(initial.savedAt);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [approval, setApproval] = useState<Approval>(initial.approval);
  // True when a change cleared an approval (until it's approved again).
  const [approvalLost, setApprovalLost] = useState(false);
  const [attachment, setAttachment] = useState(initial.attachmentNote ?? null);
  const [remake, setRemake] = useState<{ busy: boolean; message: string | null; error: string | null }>({ busy: false, message: null, error: null });
  // The letter is made when the draft first saves; pick it up when the page refreshes.
  const noteHref = initial.attachmentNote?.href ?? null;
  const noteName = initial.attachmentNote?.name ?? null;
  useEffect(() => {
    if (noteHref && noteName) setAttachment((cur) => (cur && cur.href.split("?")[0] === noteHref ? cur : { name: noteName, href: noteHref }));
  }, [noteHref, noteName]);
  const [uploading, setUploading] = useState<Set<string>>(new Set());
  const [photoError, setPhotoError] = useState<string | null>(null);
  const templateMode = initial.mode === "template";
  const [crop, setCrop] = useState<{ blockId: string; side: PhotoSide; src: string; aspect: number | null } | null>(null);
  const [childPick, setChildPick] = useState<{ blockId: string; side: PhotoSide } | null>(null);
  const [galleryPick, setGalleryPick] = useState<{ blockId: string; side: PhotoSide } | null>(null);
  const [panel, setPanel] = useState<null | "to" | "preview" | "test" | "template" | "review">(null);
  const [notice, setNotice] = useState<string | null>(
    initial.notice ??
      (templateMode
        ? `Editing the "${initial.templateLabel}" template. Changes are saved to this template only. Emails already started from it don't change.`
        : initial.templateLabel && !initial.batchIds.length && !initial.firstVisit
          ? `Started from the "${initial.templateLabel}" template. This is a new draft: changing it won't change the template.`
          : null)
  );
  const [reminder] = useState<DesignReminder | null>(initial.reminder ?? null);
  // Preview and Send test: sample names, or one recipient's own details.
  const [previewAs, setPreviewAs] = useState<string>(certificate ? initial.recipients[0]?.key ?? "" : "sample");
  const [previewValues, setPreviewValues] = useState<Record<string, string | null> | null>(null);
  // Scheduled send (0110). Any change takes it off the schedule.
  const [scheduled, setScheduled] = useState<{ at: string; byName: string | null } | null>(initial.scheduled ?? null);
  const [testedTo, setTestedTo] = useState<string | null>(null);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [result, setResult] = useState<{ sent: number; failed: Array<{ email: string; error: string }> } | null>(null);
  const [logoUrl, setLogoUrl] = useState(LOGO_PATH);
  useEffect(() => setLogoUrl(`${window.location.origin}${LOGO_PATH}`), []);

  // ---- Undo / redo ----
  const setDesign = useCallback(
    (next: Design, record: boolean) => {
      if (record) {
        setPast((p) => [...p.slice(-UNDO_LIMIT + 1), editSnapshot.current ?? design]);
        editSnapshot.current = null;
        setFuture([]);
      } else if (editSnapshot.current) {
        // First change in a text edit: one undo step for the whole edit.
        const snap = editSnapshot.current;
        editSnapshot.current = null;
        setPast((p) => [...p.slice(-UNDO_LIMIT + 1), snap]);
        setFuture([]);
      }
      setDesignState(next);
      setSave((s) => (s === "needs_recipients" ? s : "dirty"));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [design]
  );
  // Undo changes the wording, never who a first visit invitation is for.
  const keepFamily = (d: Design): Design => (design.firstVisit ? { ...d, firstVisit: design.firstVisit } : d);
  const undo = () => {
    if (!past.length) return;
    setFuture((f) => [design, ...f]);
    setDesignState(keepFamily(past[past.length - 1]));
    setPast((p) => p.slice(0, -1));
    setSave((s) => (s === "needs_recipients" ? s : "dirty"));
  };
  const redo = () => {
    if (!future.length) return;
    setPast((p) => [...p, design]);
    setDesignState(keepFamily(future[0]));
    setFuture((f) => f.slice(1));
    setSave((s) => (s === "needs_recipients" ? s : "dirty"));
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---- Fingerprint (what approval covers) ----
  const normalized = useMemo(() => normalizeDesign(design), [design]);
  const fingerprint = useMemo(
    () => contentFingerprint({ subject, previewText, design: normalized, recipients: recipients.map((r) => r.email) }),
    [subject, previewText, normalized, recipients]
  );
  const approvedNow = Boolean(approval && approval.hash === fingerprint);

  // ---- Autosave ----
  const saving = useRef(false);
  const again = useRef(false);
  const latest = useRef({ recipients, subject, previewText, design, rows });
  latest.current = { recipients, subject, previewText, design, rows };

  const saveNow = useCallback(async () => {
    if (saving.current) {
      again.current = true;
      return;
    }
    const cur = latest.current;
    if (templateMode && initial.templateKey) {
      saving.current = true;
      setSave("saving");
      setSaveError(null);
      const t = await updateDesignTemplate({ key: initial.templateKey, subject: cur.subject, previewText: cur.previewText, design: cur.design });
      saving.current = false;
      if (!t.success) {
        setSave("error");
        setSaveError(t.error);
        return;
      }
      setSavedAt(t.savedAt);
      if (t.photosRemoved) setNotice("Photos of children aren't kept in templates: those spots are left empty for each email.");
      const changed = latest.current.design !== cur.design || latest.current.subject !== cur.subject || latest.current.previewText !== cur.previewText;
      setSave(changed ? "dirty" : "saved");
      if (again.current || changed) {
        again.current = false;
        void saveNow();
      }
      return;
    }
    if (cur.recipients.length === 0) {
      setSave("needs_recipients");
      return;
    }
    saving.current = true;
    setSave("saving");
    setSaveError(null);
    const res = await saveDesignDraft({
      batchIds: cur.rows.map((r) => r.id),
      recipients: cur.recipients.map((r) => ({ email: r.email, name: cur.design.firstVisit && !r.enquiryId ? cur.design.firstVisit.parent.trim() || null : r.name, childId: r.childIds.length === 1 ? r.childIds[0] : null, billPayerId: r.billPayerId, staffId: r.staffId, enquiryId: r.enquiryId })),
      subject: cur.subject,
      previewText: cur.previewText,
      design: cur.design,
      templateKey: initial.templateKey,
      reminder,
    });
    saving.current = false;
    if (!res.success) {
      setSave("error");
      setSaveError(res.error);
      return;
    }
    const ordered = cur.recipients.map((r) => res.rows.find((x) => x.email.toLowerCase() === r.email.toLowerCase())!).filter(Boolean);
    setRows(ordered);
    setSavedAt(res.savedAt);
    setApproval((prev) => {
      if (prev && !res.approval) setApprovalLost(true);
      return res.approval;
    });
    if (!cur.rows.length && ordered[0]) {
      // A pay parity step email gets its letter on first save: reopen it so the letter shows.
      if (reminder?.kind === "pay_parity_step") {
        router.replace(`/email/design?draftId=${ordered[0].id}`);
        router.refresh();
        setSave("saved");
        return;
      }
      window.history.replaceState(null, "", `/email/design?draftId=${ordered[0].id}`);
    }
    const changedSince = latest.current.design !== cur.design || latest.current.subject !== cur.subject || latest.current.previewText !== cur.previewText || latest.current.recipients !== cur.recipients;
    setSave(changedSince ? "dirty" : "saved");
    if (again.current || changedSince) {
      again.current = false;
      void saveNow();
    }
  }, [initial.templateKey, templateMode, reminder]);

  useEffect(() => {
    if (save !== "dirty") return;
    const t = setTimeout(() => void saveNow(), 1200);
    return () => clearTimeout(t);
  }, [save, design, subject, previewText, recipients, saveNow]);

  useEffect(() => {
    const onBefore = (e: BeforeUnloadEvent) => {
      if ((save === "dirty" || save === "saving" || save === "error" || (save === "needs_recipients" && past.length > 0)) && !result) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBefore);
    return () => window.removeEventListener("beforeunload", onBefore);
  }, [save, past.length, result]);

  const touch = () => setSave(!templateMode && latest.current.recipients.length === 0 ? "needs_recipients" : "dirty");

  // ---- First visit invitation ----
  const visitSetup = initial.firstVisit ?? null;
  const visit: FirstVisitOptions | null = !templateMode && visitSetup && isFirstVisit(design) ? design.firstVisit ?? firstVisitDefaults(visitSetup.links) : null;
  const [checking, setChecking] = useState(false);
  const patchVisit = (patch: Partial<FirstVisitOptions>) => {
    const cur = latest.current.design;
    const next: Design = { ...cur, firstVisit: { ...(cur.firstVisit ?? firstVisitDefaults(visitSetup?.links)), ...patch } };
    // Two changes in one click build on each other.
    latest.current = { ...latest.current, design: next };
    setDesignState(next);
    touch();
  };
  /** Other visit times, for this email only. */
  const changeTimes = (times: string) => {
    const next = withVisitTimes(latest.current.design, times);
    latest.current = { ...latest.current, design: next };
    setDesignState(next);
    touch();
  };
  /** The subject as this family will read it. {{visit_who}} is shown as "and
   * Isla" (or "at Beach Kids"), and stays a field while those words are there,
   * so a corrected name carries through. */
  const who = visit ? visitWho(visit) : "";
  const subjectShown = visit ? subject.split("{{visit_who}}").join(who) : subject;
  const typeSubject = (v: string) => {
    setSubject(visit && subject.includes("{{visit_who}}") ? v.replace(who, () => "{{visit_who}}") : v);
    touch();
  };
  /** A different family: the last one's names, reply, fees note and any
   * wording changed for them all go, along with undo, so nothing about them
   * can end up in someone else's email. */
  const chooseFamily = (r: Recipient | null, names: { parent: string; child: string }) => {
    if (!visit || !visitSetup || !r) return;
    const before = latest.current.recipients[0] ?? null;
    if (before && before.key === r.key && (before.enquiryId === r.enquiryId || !before.enquiryId)) {
      // The same person (perhaps now linked to their enquiry): keep what's written.
      setRecipients([r]);
      patchVisit({ parent: visit.parent || names.parent, child: visit.child || names.child });
      return;
    }
    if (!before) {
      setRecipients([r]);
      patchVisit({ parent: names.parent || visit.parent, child: names.child || visit.child });
    } else {
      setRecipients([r]);
      setDesignState({ ...cloneDesign(visitSetup.baseDesign), firstVisit: { ...visit, parent: names.parent, child: names.child, reply: "", replyOn: false, fees: "", feesChecked: false, show: { ...visit.show, fees: false } } });
      setSubject(visitSetup.base.subject);
      setPreviewText(visitSetup.base.previewText);
      setPast([]);
      setFuture([]);
      editSnapshot.current = null;
      setSelectedId(null);
      setTestedTo(null);
      setNotice("You chose a different family, so the last one's names, reply and wording changes were cleared.");
    }
    setSave("dirty");
  };
  const settle = async () => {
    await new Promise((r) => setTimeout(r, 0));
    while (saving.current) await new Promise((r) => setTimeout(r, 120));
    await saveNow();
    await new Promise((r) => setTimeout(r, 0));
  };
  /** Checks the two links again and saves, then opens the review. */
  const reviewVisit = async () => {
    if (!visit || checking) return;
    setChecking(true);
    try {
      const now = await firstVisitLinksNow();
      if (!now.success) {
        setNotice(now.error);
        return;
      }
      const was = latest.current.design.firstVisit?.links;
      if (was && (was.enrol !== now.links.enrol || was.handbook !== now.links.handbook)) {
        patchVisit({ links: now.links });
        setNotice(linkNotice(was, now.links));
      }
      await settle();
      setPanel("review");
    } finally {
      setChecking(false);
    }
  };

  // ---- Photos ----
  const beforePhoto = useRef<Design | null>(null);
  const patchPhoto = (blockId: string, side: PhotoSide, fn: (p: Photo) => Photo) => {
    // Applied to the latest design (other edits may have happened during an upload).
    setDesignState((d) => {
      beforePhoto.current = d;
      return {
        ...d,
        blocks: d.blocks.map((b): Block => {
          if (b.id !== blockId) return b;
          const cur = photoAt(b, side);
          return cur ? withPhoto(b, side, fn(cur)) : b;
        }),
      };
    });
    setPast((p) => (beforePhoto.current ? [...p.slice(-UNDO_LIMIT + 1), beforePhoto.current] : p));
    setFuture([]);
    touch();
  };
  const aspectFor = (blockId: string) => (latest.current.design.blocks.find((b) => b.id === blockId)?.type === "photos3" ? TRIO_ASPECT : null);
  const withUpload = async (key: string, work: () => Promise<void>) => {
    setPhotoError(null);
    setUploading((u) => new Set(u).add(key));
    try {
      await work();
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : "The photo didn't upload.");
    } finally {
      setUploading((u) => {
        const n = new Set(u);
        n.delete(key);
        return n;
      });
    }
  };
  const onPickPhoto = (blockId: string, side: PhotoSide, file: Blob, people: Photo["people"] = { status: "unknown" }, galleryId: string | null = null) =>
    withUpload(`${blockId}:${side}`, async () => {
      const up = await uploadPhotoFile(file, "photo", aspectFor(blockId));
      // A new photo: who's in it hasn't been checked yet (unless we know).
      // Only a copy of a Photos photo keeps its link to the gallery.
      patchPhoto(blockId, side, (p) => {
        const { galleryId: _old, ...rest } = p;
        return galleryId ? { ...rest, ...up, people, galleryId } : { ...rest, ...up, people };
      });
    });
  /** A photo chosen from Photos: a resized copy goes into the email. */
  const onGalleryChosen = async (pick: { blockId: string; side: PhotoSide }, chosen: { url: string; people: Photo["people"]; photoId: string }) => {
    const res = await fetch(chosen.url);
    if (!res.ok) throw new Error("That photo couldn't be opened. Try again.");
    const blob = await res.blob();
    setGalleryPick(null);
    await onPickPhoto(pick.blockId, pick.side, blob, chosen.people, chosen.photoId);
  };
  const onBannerArt = (blockId: string, file: File) =>
    withUpload(`${blockId}:art`, async () => {
      const up = await uploadPhotoFile(file, "banner");
      if (!up.src) throw new Error("The artwork didn't upload.");
      const art = { builtin: null, src: up.src, path: up.path, width: up.width, height: up.height };
      setDesign({ ...latest.current.design, blocks: latest.current.design.blocks.map((b) => (b.id === blockId && b.type === "banner" ? { ...b, art } : b)) }, true);
    });
  const photoOf = (blockId: string, side: PhotoSide): Photo | null => {
    const b = design.blocks.find((x) => x.id === blockId);
    return b ? photoAt(b, side) : null;
  };

  // ---- The child this email is about ----
  const childIds = Array.from(new Set(recipients.flatMap((r) => r.childIds)));
  const onlyChild = childIds.length === 1 && recipients.every((r) => r.childIds.length === 1) ? childIds[0] : null;
  const childName = onlyChild ? (recipients.find((r) => r.childIds[0] === onlyChild)?.childNames[0] ?? "").trim().split(/\s+/)[0] || "This child" : null;
  const photoChild = !templateMode && onlyChild && childName ? { id: onlyChild, name: childName } : null;
  // Changing the child takes the previous child's photos out, so they can
  // never go to another family.
  const childKey = childIds.slice().sort().join(",");
  const lastChildKey = useRef(childKey);
  useEffect(() => {
    if (lastChildKey.current === childKey) return;
    const had = lastChildKey.current;
    lastChildKey.current = childKey;
    if (!had) return;
    if (photosIn(latest.current.design).some((p) => p.photo.src)) {
      setDesign(clearPhotos(latest.current.design), true);
      setNotice("The child changed, so the photos were taken out. Add photos for this child.");
    }
    setPreviewAs("sample");
    setPreviewValues(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [childKey]);

  // ---- Preview as one recipient ----
  const targetFor = (key: string): PreviewTarget | null => {
    const r = recipients.find((x) => x.key === key);
    if (!r) return null;
    const child = r.childIds.length === 1 ? r.childIds[0] : null;
    return {
      childId: child,
      enquiryId: r.enquiryId,
      staffName: r.staffId ? r.name : null,
      recipientName: r.name,
      birthdayOn: reminder?.kind === "birthday" && reminder.childId === child ? reminder.date : null,
      staffId: r.staffId,
      reminderKind: certificate ? "certificate_renewal" : reminder && !child && reminder.staffId === r.staffId ? reminder.kind : null,
    };
  };
  useEffect(() => {
    let live = true;
    const t = previewAs === "sample" ? null : targetFor(previewAs);
    if (!t) {
      setPreviewValues(null);
      return;
    }
    // Renewals already contain the teacher's details. Never substitute sample
    // fields if a preview lookup fails; any extra fields stay visibly unfilled.
    designPreviewValues(t).then(
      (res) => live && setPreviewValues(res.success ? res.values : certificate ? {} : null),
      () => live && setPreviewValues(certificate ? {} : null)
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewAs, certificate]);
  // An invitation already holds its one family's details, so there's nothing to pick.
  const previewChoices = (visit ? [] : recipients).slice(0, 20).map((r) => ({ key: r.key, label: r.childNames.length === 1 ? `${r.name} (${r.childNames[0]})` : r.name }));
  if (!certificate) previewChoices.unshift({ key: "sample", label: "Sample names" });

  // A change (wording, design, photos, recipients) takes it off the
  // schedule; the database does the same when it's saved.
  useEffect(() => {
    if (scheduled && save === "dirty") {
      setScheduled(null);
      setNotice("You changed this email, so it's no longer scheduled. Approve it again and schedule it when it's ready.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save]);

  if (result) return <SentPanel result={result} />;

  const statusText =
    save === "saving"
      ? "Saving…"
      : save === "saved"
        ? `Saved${savedAt ? ` ${fmtTime(savedAt)}` : ""}`
        : save === "error"
          ? "Not saved"
          : save === "idle"
            ? "Not saved yet"
          : save === "needs_recipients"
            ? "Not saved yet: choose who it's to"
            : "Unsaved changes";
  const leadId = rows[0]?.id ?? null;

  return (
    <div className="flex flex-col gap-4">
      {initial.failedNote && <p className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal">{initial.failedNote}</p>}
      {notice && (
        <p role="status" className="rounded-xl border border-status-ready/30 bg-status-readyBg px-4 py-3 text-sm text-charcoal" data-design-notice>
          {notice}
        </p>
      )}

      {scheduled && !templateMode && (
        <ScheduledBar
          at={scheduled.at}
          byName={scheduled.byName}
          busy={scheduleBusy}
          onChange={() => {
            if (save === "dirty") void saveNow();
            setPanel("review");
          }}
          onCancel={async () => {
            if (!leadId) return;
            setScheduleBusy(true);
            const res = await cancelScheduledEmail(leadId);
            setScheduleBusy(false);
            if (!res.success) return setNotice(res.error);
            setScheduled(null);
            setNotice("Schedule cancelled. The email is kept as a draft, still approved.");
          }}
        />
      )}

      {visit && visitSetup && (
        <FirstVisitPanel
          value={visit}
          setup={visitSetup}
          recipient={recipients[0] ?? null}
          enquiries={directory.enquiries}
          sender={sender.from}
          onChange={patchVisit}
          onRecipient={chooseFamily}
          onEmailFixed={(email) => {
            setRecipients((rs) => rs.map((r) => ({ ...r, key: email.toLowerCase(), email, name: email })));
            touch();
          }}
          onLinks={(links) => patchVisit({ links })}
          times={visitTimes(design)}
          usualTimes={visitTimes(visitSetup.baseDesign)}
          onTimes={changeTimes}
        />
      )}

      {/* To, subject and preview text */}
      <section className="flex flex-col gap-3 rounded-2xl border border-charcoal/10 bg-white p-4" aria-label="Email details">
        {!templateMode && !visit && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-24 shrink-0 text-sm font-medium text-charcoal">To</span>
          <span className="min-w-0 flex-1 truncate text-sm text-charcoal" data-to-summary>
            {recipients.length === 0 ? <span className="text-charcoal/60">Nobody yet</span> : recipients.length <= 3 ? recipients.map((r) => r.name).join(", ") : `${recipients.length} recipients`}
          </span>
          {lockRecipients ? (
            <span className="text-xs text-charcoal/70" data-recipients-locked>
              {lockRecipients}
            </span>
          ) : (
            <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={() => setPanel("to")} data-choose-recipients>
              {recipients.length ? "Change recipients" : "Choose recipients"}
            </button>
          )}
        </div>
        )}
        {!certificate && attachment && (
          <div className="flex flex-col gap-1" data-attachment-note>
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-24 shrink-0 text-sm font-medium text-charcoal">Attached</span>
              <a href={attachment.href} target="_blank" rel="noreferrer" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" data-attachment-link>
                {attachment.name}
              </a>
              <span className="text-xs text-charcoal/60">Preview the PDF before approving.</span>
              {leadId && (
                <button
                  type="button"
                  className="btn-secondary px-3 py-1.5 text-sm"
                  disabled={remake.busy}
                  onClick={async () => {
                    setRemake({ busy: true, message: null, error: null });
                    const res = await remakeDraftLetter(leadId);
                    if (!res.success) return setRemake({ busy: false, message: null, error: res.error });
                    setAttachment({ name: res.fileName, href: `${res.href}?v=${Date.now()}` });
                    if (res.clearedApproval) {
                      setApproval(null);
                      setApprovalLost(true);
                    }
                    setRemake({ busy: false, error: null, message: `Letter remade from their record as it is now${res.clearedApproval ? ". Approve the email again before it goes" : ""}.` });
                  }}
                  data-remake-letter
                >
                  {remake.busy ? "Remaking…" : "Remake letter"}
                </button>
              )}
            </div>
            {remake.message && (
              <p role="status" className="text-xs text-status-ready" data-remake-done>
                {remake.message}
              </p>
            )}
            {remake.error && (
              <p role="alert" className="text-xs text-status-action" data-remake-error>
                {remake.error}
              </p>
            )}
          </div>
        )}
        <label className="flex flex-wrap items-center gap-2">
          <span className="w-24 shrink-0 text-sm font-medium text-charcoal">Subject</span>
          <input
            id="design-subject"
            className="input min-w-0 flex-1"
            maxLength={250}
            value={subjectShown}
            onChange={(e) => typeSubject(e.target.value)}
            placeholder="What's this email about?"
          />
        </label>
        {isFirstVisit(design) && !visit && subject.includes("{{visit_who}}") && <p className="text-xs text-charcoal/60 sm:pl-[6.5rem]">{"{{visit_who}}"} becomes &ldquo;and Isla&rdquo;, or &ldquo;at Beach Kids&rdquo; when there&apos;s no child&apos;s name.</p>}
        <label className="flex flex-wrap items-center gap-2">
          <span className="w-24 shrink-0 text-sm font-medium text-charcoal">Preview text</span>
          <input
            id="design-preview-text"
            className="input min-w-0 flex-1"
            maxLength={200}
            value={previewText}
            onChange={(e) => {
              setPreviewText(e.target.value);
              touch();
            }}
            placeholder={certificate ? "Shown next to the subject in the teacher's inbox" : "Shown next to the subject in a parent's inbox"}
          />
        </label>
        {!photoChild && !lockRecipients && !isFirstVisit(design) && (
          <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1" data-photo-use={designPhotoUse(design)}>
            <legend className="sr-only">What kind of email is this, for photo permission</legend>
            <span className="w-24 shrink-0 text-sm font-medium text-charcoal">Photos as</span>
            {(
              [
                ["newsletter", "Newsletter", "Images in whānau newsletters"],
                ["notices", "Centre notice", "Images in centre notices"],
              ] as const
            ).map(([value, label, hint]) => (
              <label key={value} className="flex items-center gap-1.5 text-sm" title={`Children in photos need: ${hint}`}>
                <input
                  type="radio"
                  name="design-photo-use"
                  className="accent-charcoal"
                  checked={designPhotoUse(design) === value}
                  onChange={() => {
                    const { photoUse: _u, ...rest } = design;
                    setDesign(value === "notices" ? { ...rest, photoUse: "notices" } : rest, true);
                  }}
                  data-photo-use-option={value}
                />
                {label}
              </label>
            ))}
            <span className="text-xs text-charcoal/60">Children in its photos need a yes for {designPhotoUse(design) === "notices" ? "images in centre notices" : "images in whānau newsletters"}.</span>
          </fieldset>
        )}
      </section>

      {/* Action bar */}
      <div className="-mx-1 flex flex-wrap items-center gap-2 rounded-2xl border border-charcoal/10 bg-white/95 px-3 py-2 shadow-sm backdrop-blur sm:sticky sm:top-0 sm:z-30" data-design-actions>
        <span
          role="status"
          className={cn(
            "rounded-full px-2.5 py-1 text-xs font-medium",
            save === "saved" ? "bg-status-readyBg text-status-ready" : save === "error" ? "bg-status-actionBg text-status-action" : save === "needs_recipients" ? "bg-status-attentionBg text-status-attention" : "bg-sand-100 text-charcoal/70"
          )}
          data-save-status={save}
        >
          {statusText}
        </span>
        {save === "error" && (
          <button type="button" className="text-xs font-medium text-lilac-700 underline" onClick={() => void saveNow()}>
            Try again
          </button>
        )}
        <span className="flex">
          <button type="button" className="btn-ghost px-2.5 py-1.5 text-sm" disabled={!past.length} onClick={undo} title="Undo (Ctrl+Z)" data-undo>
            ↶ Undo
          </button>
          <button type="button" className="btn-ghost px-2.5 py-1.5 text-sm" disabled={!future.length} onClick={redo} title="Redo" data-redo>
            ↷ Redo
          </button>
        </span>
        <span className="ml-auto flex flex-wrap gap-2">
          <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={() => setPanel("preview")} data-open-preview>
            Preview
          </button>
          <button type="button" className="btn-secondary px-3 py-1.5 text-sm" disabled={certificate && !targetFor(previewAs)?.staffId} onClick={() => setPanel("test")} data-open-test>
            Send test
          </button>
          {!lockRecipients && (
            <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={() => setPanel("template")} data-open-template>
              {templateMode ? "Save a copy as a new template" : "Save as template"}
            </button>
          )}
          {templateMode ? (
            <Link href="/email/templates" className="btn-primary px-3 py-1.5 text-sm" data-done-template>
              Done
            </Link>
          ) : (
          <button
            type="button"
            className="btn-primary px-3 py-1.5 text-sm"
            disabled={visit ? recipients.length === 0 || checking : !leadId || recipients.length === 0}
            title={visit ? (recipients.length === 0 ? "Choose who it's for first" : undefined) : !leadId ? "Choose recipients first" : undefined}
            onClick={() => {
              if (visit) return void reviewVisit();
              if (save === "dirty") void saveNow();
              setPanel("review");
            }}
            data-open-review
          >
            {checking ? "Checking…" : approvedNow ? "Send…" : "Review & send"}
          </button>
          )}
        </span>
        {saveError && <p className="w-full text-xs text-status-action">{saveError}</p>}
        {(approvalLost || (approval && !approvedNow)) && <p className="w-full text-xs text-status-attention" data-approval-cleared>Changed since it was approved. It needs approving again before it can be sent.</p>}
      </div>

      {photoError && (
        <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          {photoError}
        </p>
      )}

      <div className="rounded-2xl bg-[#f4f2f7] px-2 py-6 sm:px-6" onClick={() => setSelectedId(null)}>
        <div onClick={(e) => e.stopPropagation()}>
          <DesignCanvas
            design={design}
            logoSrc={LOGO_PATH}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onChange={setDesign}
            onBeginTextEdit={() => {
              editSnapshot.current = design;
            }}
            uploading={uploading}
            onPickPhoto={(id, side, f) => void onPickPhoto(id, side, f)}
            onCrop={(id, side) => {
              const p = photoOf(id, side);
              if (p?.src) setCrop({ blockId: id, side, src: p.src, aspect: aspectFor(id) });
            }}
            onBannerArt={(id, f) => void onBannerArt(id, f)}
            photoChild={photoChild}
            onChildPhoto={(id, side) => (initial.photosAvailable ? setGalleryPick({ blockId: id, side }) : setChildPick({ blockId: id, side }))}
            onGalleryPhoto={initial.photosAvailable ? (id, side) => setGalleryPick({ blockId: id, side }) : null}
            photoUse={photoChild ? "newsletter" : designPhotoUse(design)}
          />
        </div>
      </div>
      <p className="text-center text-xs text-charcoal/60">
        {certificate ? "The teacher sees this from" : "Families see this from"} {sender.from.replace(/<.*>/, "").trim() || "Beach Kids"}.{" "}
        {certificate ? "Use Preview to print or save a PDF for your records. No PDF is attached." : "Use Preview to check it on a phone."}{" "}
        <Link href="/email/templates" className="underline">
          Templates
        </Link>
      </p>

      <Drawer open={panel === "to"} onRequestClose={() => setPanel(null)} title="Who's it to?" description="Each person gets their own copy, with their names filled in.">
        {panel === "to" && (
          <div className="flex flex-col gap-4">
            <RecipientPicker
              directory={directory}
              recipients={recipients}
              missing={missing}
              onChange={(next) => {
                setRecipients(next.recipients);
                setMissing(next.missing);
                setSave(next.recipients.length ? "dirty" : "needs_recipients");
              }}
            />
            <div className="flex justify-end">
              <button type="button" className="btn-primary" onClick={() => setPanel(null)}>
                Done
              </button>
            </div>
          </div>
        )}
      </Drawer>

      {panel === "preview" && (
        <PreviewDialog
          certificate={certificate}
          design={normalized}
          subject={subject}
          previewText={previewText}
          logoUrl={logoUrl}
          senderName={sender.from.replace(/<.*>/, "").trim() || "Beach Kids"}
          onClose={() => setPanel(null)}
          choices={previewChoices}
          as={previewAs}
          onAs={setPreviewAs}
          values={previewAs === "sample" ? null : previewValues}
          note={visit ? `Exactly as ${visit.parent.trim() || "this family"} will see it.` : undefined}
        />
      )}
      {panel === "test" && (
        <TestDialog
          addresses={testAddresses}
          design={normalized}
          subject={subject}
          previewText={previewText}
          recipientCount={recipients.length}
          onClose={() => setPanel(null)}
          choices={previewChoices}
          as={previewAs}
          onAs={setPreviewAs}
          target={previewAs === "sample" ? null : targetFor(previewAs)}
          onTested={setTestedTo}
          filledAs={visit ? visit.parent.trim() || "this family" : null}
        />
      )}
      {panel === "template" && (
        <TemplateDialog
          childName={visit ? visit.child.trim() || visit.parent.trim() || null : photoChild?.name ?? null}
          design={normalized}
          subject={subject}
          previewText={previewText}
          onClose={() => setPanel(null)}
          onSaved={(name) => {
            setPanel(null);
            setNotice(`Saved as a template: "${name}". Find it in Email → Templates. This draft carries on separately.`);
            router.refresh();
          }}
        />
      )}
      {panel === "review" && leadId && (
        <ReviewDialog
          leadId={leadId}
          fingerprint={fingerprint}
          saved={save === "saved"}
          approval={approval}
          recipientCount={recipients.length}
          onApproved={(a) => {
            setApproval(a);
            setApprovalLost(false);
          }}
          onClose={() => setPanel(null)}
          subject={subject}
          birthday={reminder?.kind === "birthday" ? reminder.date : null}
          childName={reminder?.kind === "birthday" ? photoChild?.name ?? null : null}
          scheduledAt={scheduled?.at ?? null}
          testedTo={testedTo}
          details={
            visit && visitSetup && recipients[0] ? (
              <dl className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-1 rounded-xl bg-lilac-50 px-3 py-2.5" data-review-details>
                <dt className="text-charcoal/70">To</dt>
                <dd className="break-all">
                  <strong>{recipients[0].email}</strong>
                  {recipients[0].enquiryId ? ` (${recipients[0].name}, from their enquiry)` : visit.parent.trim() ? ` (${visit.parent.trim()})` : ""}
                </dd>
                <dt className="text-charcoal/70">From</dt>
                <dd className="break-all">{sender.from}</dd>
                <dt className="text-charcoal/70">Replies go to</dt>
                <dd className="break-all">{visitSetup.replyTo}</dd>
                <dt className="text-charcoal/70">Subject</dt>
                <dd>{subjectShown}</dd>
              </dl>
            ) : null
          }
          onScheduled={(s) => {
            setPanel(null);
            setScheduled({ at: s.at, byName: "you" });
            setNotice(`Scheduled for ${s.label}. It moves to Email → Scheduled until then. Open it there to change the time or cancel.`);
            // Scheduled emails open read-only: show that view now.
            if (leadId) router.replace(`/email/design?draftId=${leadId}&scheduled=1`);
            router.refresh();
          }}
          onSent={(r) => {
            // No refresh here: the draft is now sent, so reloading this page
            // would leave the summary below.
            setPanel(null);
            setResult(r);
          }}
        />
      )}
      {galleryPick && (
        <PhotoPickerDialog
          uses={photoChild ? ["birthday"] : [designPhotoUse(design)]}
          child={photoChild}
          title={photoChild ? `Choose from ${photoChild.name}'s photos` : "Choose from Photos"}
          recordTab={
            photoChild
              ? {
                  label: "Profile and learning stories",
                  content: (
                    <ChildRecordPhotos
                      child={photoChild}
                      onChosen={async (blob, people) => {
                        const pick = galleryPick;
                        setGalleryPick(null);
                        await onPickPhoto(pick.blockId, pick.side, blob, people);
                      }}
                    />
                  ),
                }
              : undefined
          }
          onClose={() => setGalleryPick(null)}
          onChosen={(chosen) => onGalleryChosen(galleryPick, chosen)}
        />
      )}
      {childPick && photoChild && (
        <ChildPhotoDialog
          child={photoChild}
          onClose={() => setChildPick(null)}
          onChosen={async (blob, people) => {
            const pick = childPick;
            setChildPick(null);
            await onPickPhoto(pick.blockId, pick.side, blob, people);
          }}
        />
      )}
      {crop && (
        <CropDialog
          fixedAspect={crop.aspect}
          src={crop.src}
          onClose={() => setCrop(null)}
          onCropped={(up) => {
            patchPhoto(crop.blockId, crop.side, (p) => ({ ...p, ...up }));
            setCrop(null);
          }}
        />
      )}
    </div>
  );
}
