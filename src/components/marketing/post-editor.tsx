"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Panel } from "@/components/ui/panel";
import { Modal } from "@/components/ui/modal";
import { SaveStatus, useSaveState } from "@/components/ui/save-status";
import { MediaSection } from "@/components/marketing/media-section";
import { PeopleSection } from "@/components/marketing/people-section";
import { PostPreview } from "@/components/marketing/post-preview";
import { ReviewModal } from "@/components/marketing/review-modal";
import { PublishOutcomes } from "@/components/marketing/publish-outcomes";
import { CaptionAssist } from "@/components/marketing/caption-assist";
import { deleteDraftPost, publishPostNow, removePostMedia, saveMarketingDraft, schedulePost, uploadPostMedia } from "@/lib/actions/marketing";
import { postChecks } from "@/lib/marketing/readiness";
import { captionFor, outdatedReason } from "@/lib/marketing/post-state";
import { expectedPublishWindow, runStartNzTimeOn } from "@/lib/marketing/publish-schedule";
import { addDaysIso, nzWallTimeToUtcIso, utcIsoToNzWallTime } from "@/lib/marketing/timezone";
import { nzWindow } from "@/lib/marketing/format";
import { cn } from "@/lib/utils";
import type { Idea } from "@/lib/marketing/ideas";
import type { MarketingConnection, MarketingPlatform, MarketingPost } from "@/lib/types";

type Fields = {
  title: string;
  caption: string;
  separate: boolean;
  captionFacebook: string;
  captionInstagram: string;
  platforms: MarketingPlatform[];
  plannedDate: string;
  plannedTime: string;
};

const BACKUP_PREFIX = "earlydesk:marketing-draft:";

function fieldsFrom(post: MarketingPost | null, idea: Idea | null): Fields {
  const planned = post?.scheduledAt ? utcIsoToNzWallTime(post.scheduledAt) : null;
  return {
    title: post ? post.title ?? "" : idea?.draftTitle ?? "",
    caption: post ? post.caption : idea?.startCaption ?? "",
    separate: Boolean(post?.captionFacebook || post?.captionInstagram),
    captionFacebook: post?.captionFacebook ?? post?.caption ?? "",
    captionInstagram: post?.captionInstagram ?? post?.caption ?? "",
    platforms: post?.platforms ?? ["facebook", "instagram"],
    plannedDate: planned?.date ?? "",
    plannedTime: planned?.time ?? "",
  };
}

function snapshot(f: Fields) {
  return JSON.stringify(f);
}

function readBackup(key: string): { fields: Fields; savedAt: number } | null {
  try {
    const raw = window.localStorage.getItem(BACKUP_PREFIX + key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function writeBackup(key: string, fields: Fields) {
  try {
    window.localStorage.setItem(BACKUP_PREFIX + key, JSON.stringify({ fields, savedAt: Date.now() }));
  } catch {
    /* storage unavailable — autosave still protects the draft */
  }
}
function clearBackup(key: string) {
  try {
    window.localStorage.removeItem(BACKUP_PREFIX + key);
  } catch {
    /* ignore */
  }
}

export function PostEditor({
  post,
  connections,
  idea,
  aiAvailable,
  titleSupported,
  suggestionKey,
  todayNz,
  photosAvailable = false,
  canConfirmPeople = false,
}: {
  post: MarketingPost | null;
  connections: MarketingConnection[];
  idea: Idea | null;
  aiAvailable: boolean;
  titleSupported: boolean;
  suggestionKey: string | null;
  todayNz: string;
  /** Photos (stage 4): this login can choose from the Photos gallery. */
  photosAvailable?: boolean;
  /** Photos (stage 4): this login can confirm everyone pictured is accounted for. */
  canConfirmPeople?: boolean;
}) {
  const router = useRouter();
  const [id, setId] = useState<string | null>(post?.id ?? null);
  const [f, setF] = useState<Fields>(() => fieldsFrom(post, idea));
  const fRef = useRef(f);
  fRef.current = f;
  const lastSaved = useRef(snapshot(fieldsFrom(post, idea)));
  const saving = useRef<Promise<string | null> | null>(null);
  const save = useSaveState();
  const [titleNote, setTitleNote] = useState(false);
  const [recovered, setRecovered] = useState<{ fields: Fields; savedAt: number } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hasPublished = Boolean(post?.platformResults.some((r) => r.status === "published" || r.status === "publishing"));
  const editable = !post || (post.status === "draft" || post.status === "failed") && !hasPublished;
  const backupKey = id ?? "new";

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  // Draft recovery: offer changes that were typed but never reached the server.
  useEffect(() => {
    if (!editable) return;
    const b = readBackup(backupKey);
    if (!b) return;
    const serverTime = post ? new Date(post.updatedAt).getTime() : 0;
    if (b.savedAt > serverTime && snapshot(b.fields) !== lastSaved.current) setRecovered(b);
    else clearBackup(backupKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const update = useCallback(
    (patch: Partial<Fields>) => {
      setF((prev) => {
        const next = { ...prev, ...patch };
        writeBackup(id ?? "new", next);
        return next;
      });
      save.markDirty();
    },
    [id, save]
  );

  /** Saves the current fields. Returns the post id, or null on failure. */
  const persist = useCallback(async (): Promise<string | null> => {
    if (saving.current) await saving.current;
    const current = fRef.current;
    const snap = snapshot(current);
    if (id && snap === lastSaved.current) return id;
    const task = (async () => {
      const out: { id: string | null } = { id: null };
      const ok = await save.run(async () => {
        const res = await saveMarketingDraft({
          id,
          title: current.title,
          caption: current.separate ? current.captionFacebook || current.captionInstagram || current.caption : current.caption,
          captionFacebook: current.separate && current.platforms.includes("facebook") ? current.captionFacebook : null,
          captionInstagram: current.separate && current.platforms.includes("instagram") ? current.captionInstagram : null,
          platforms: current.platforms,
          plannedDate: current.plannedDate || null,
          plannedTime: current.plannedDate ? current.plannedTime || runStartNzTimeOn(current.plannedDate) : null,
          suggestionKey,
        });
        if (!res.ok) throw new Error(res.error);
        out.id = res.id;
        if (!res.titleSaved && current.title.trim()) setTitleNote(true);
      });
      const newId = out.id;
      if (!ok || !newId) return null;
      lastSaved.current = snap;
      if (!id) clearBackup("new");
      if (snapshot(fRef.current) === snap) {
        clearBackup(newId);
      } else {
        writeBackup(newId, fRef.current);
        save.markDirty();
      }
      setId(newId);
      return newId;
    })();
    saving.current = task;
    const result = await task;
    saving.current = null;
    return result;
  }, [id, save, suggestionKey]);

  // Autosave two seconds after typing stops. A brand-new post is only
  // created once it has a title or caption, so an abandoned "Create post"
  // doesn't leave an empty draft behind.
  useEffect(() => {
    if (!editable || recovered) return;
    const snap = snapshot(f);
    if (snap === lastSaved.current) return;
    if (!id && !f.title.trim() && !f.caption.trim() && !f.captionFacebook.trim()) return;
    const t = setTimeout(async () => {
      const wasNew = !id;
      const newId = await persist();
      if (wasNew && newId) router.replace(`/marketing/posts/${newId}`, { scroll: false });
    }, 2000);
    return () => clearTimeout(t);
  }, [f, id, editable, recovered, persist, router]);

  // Warn before leaving with unsaved work.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (snapshot(fRef.current) !== lastSaved.current || saving.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);

  const scheduledAt = f.plannedDate ? nzWallTimeToUtcIso(f.plannedDate, f.plannedTime || runStartNzTimeOn(f.plannedDate)) : null;
  const current: MarketingPost = useMemo(
    () => ({
      id: id ?? "new",
      title: f.title,
      titleSupported,
      caption: f.separate ? f.captionFacebook || f.captionInstagram || f.caption : f.caption,
      captionFacebook: f.separate ? f.captionFacebook : null,
      captionInstagram: f.separate ? f.captionInstagram : null,
      platforms: f.platforms,
      status: post?.status ?? "draft",
      scheduledAt,
      publishedAt: post?.publishedAt ?? null,
      suggestionKey: post?.suggestionKey ?? suggestionKey,
      photoPermissionReviewed: post?.photoPermissionReviewed ?? false,
      media: post?.media ?? [],
      platformResults: post?.platformResults ?? [],
      createdAt: post?.createdAt ?? new Date().toISOString(),
      updatedAt: post?.updatedAt ?? new Date().toISOString(),
      needsPhotoPermissionReview: post?.needsPhotoPermissionReview ?? false,
    }),
    [f, id, post, scheduledAt, suggestionKey, titleSupported]
  );
  const media = current.media[0] ?? null;
  const checks = postChecks(current, { connections, mode: "schedule", nowMs });
  const outdated = post ? outdatedReason({ ...post, scheduledAt }, todayNz) : null;

  const accountName = (p: MarketingPlatform) => connections.find((c) => c.platform === (p === "facebook" ? "facebook_page" : "instagram_business") && c.status === "connected")?.externalAccountName ?? null;
  const connStatus = (p: MarketingPlatform) => connections.find((c) => c.platform === (p === "facebook" ? "facebook_page" : "instagram_business"))?.status ?? "disconnected";

  async function handleUpload(file: File, facts: { width: number | null; height: number | null; duration: number | null }, photoId: string | null = null) {
    setMediaError(null);
    setUploading(true);
    const wasNew = !id;
    const postId = await persist();
    if (!postId) {
      setUploading(false);
      setMediaError("Save the draft first — it couldn't be saved.");
      return false;
    }
    const fd = new FormData();
    fd.set("file", file);
    if (facts.width) fd.set("width", String(facts.width));
    if (facts.height) fd.set("height", String(facts.height));
    if (facts.duration) fd.set("durationSeconds", String(facts.duration));
    if (photoId) fd.set("photoId", photoId);
    const res = await uploadPostMedia(postId, fd, fRef.current.platforms);
    setUploading(false);
    if (!res.success) {
      setMediaError(res.errors.join(" "));
      return false;
    }
    if (wasNew) router.replace(`/marketing/posts/${postId}`, { scroll: false });
    else router.refresh();
    return true;
  }

  async function handleRemove() {
    if (!id || !media) return;
    setUploading(true);
    const res = await removePostMedia(media.id, id);
    setUploading(false);
    if (!res.ok) setMediaError(res.error);
    router.refresh();
  }

  async function openReview() {
    setNotice(null);
    const postId = await persist();
    if (!postId) return;
    if (!f.plannedDate) {
      const tomorrow = addDaysIso(todayNz, 1);
      update({ plannedDate: tomorrow, plannedTime: runStartNzTimeOn(tomorrow) });
    }
    setReviewOpen(true);
  }

  const togglePlatform = (p: MarketingPlatform) => {
    const next = f.platforms.includes(p) ? f.platforms.filter((x) => x !== p) : [...f.platforms, p];
    if (next.length === 0) return;
    update({ platforms: next });
  };

  const sharedCaption = f.separate ? f.captionFacebook : f.caption;
  const igLength = captionFor(current, "instagram").length;

  return (
    <div className="flex flex-col gap-5">
      {recovered && (
        <div role="status" className="flex flex-col gap-3 rounded-2xl border border-lilac-200 bg-lilac-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-charcoal">
            <span className="font-medium">Unsaved changes found.</span> This browser kept changes from {new Date(recovered.savedAt).toLocaleString("en-NZ", { timeZone: "Pacific/Auckland", dateStyle: "medium", timeStyle: "short" })} that weren&apos;t saved.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-primary px-3 py-1.5"
              onClick={() => {
                setF(recovered.fields);
                setRecovered(null);
                save.markDirty();
              }}
            >
              Restore them
            </button>
            <button
              type="button"
              className="btn-ghost px-3 py-1.5"
              onClick={() => {
                clearBackup(backupKey);
                setRecovered(null);
              }}
            >
              Discard
            </button>
          </div>
        </div>
      )}
      {notice && (
        <p role="status" className="rounded-2xl bg-status-readyBg px-5 py-3 text-sm text-charcoal">
          {notice}
        </p>
      )}
      {outdated && editable && <p className="rounded-2xl bg-status-attentionBg px-5 py-3 text-sm text-charcoal">{outdated}</p>}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,23rem)] xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="flex min-w-0 flex-col gap-5">
          {post && post.status !== "draft" && (
            <Panel title="Publishing" bodyClassName="">
              <PublishOutcomes post={post} nowMs={nowMs} />
              {hasPublished && <p className="border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal/70">This post is already live on at least one account, so its content is locked to match what families saw.</p>}
            </Panel>
          )}

          {idea && (
            <Panel title="From the idea" description={idea.title} bodyClassName="px-5 pb-5">
              <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[8rem_1fr]">
                <dt className="font-medium text-charcoal">Angle</dt>
                <dd className="text-charcoal/80">{idea.angle}</dd>
                <dt className="font-medium text-charcoal">Suitable media</dt>
                <dd className="text-charcoal/80">{idea.media}</dd>
                <dt className="font-medium text-charcoal">Confirm first</dt>
                <dd className="text-charcoal/80">
                  <ul className="ml-4 list-disc">
                    {idea.needs.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                </dd>
              </dl>
              <p className="mt-3 text-xs text-charcoal/70">These notes are for you. They&apos;re never added to the caption.</p>
            </Panel>
          )}

          <Panel title="Post" bodyClassName="flex flex-col gap-5 px-5 pb-5">
            <div>
              <label htmlFor="post-title" className="mb-1.5 block text-sm font-medium text-charcoal">
                Internal title
              </label>
              <input
                id="post-title"
                className="input"
                value={f.title}
                disabled={!editable || !titleSupported}
                maxLength={120}
                placeholder="e.g. Summer enrolment poster"
                onChange={(e) => update({ title: e.target.value })}
              />
              <p className="mt-1.5 text-sm text-charcoal/70">
                {titleSupported ? "Only staff see this. It isn't posted." : "Internal titles need the database update in migration 0066. Until then, posts are named by their caption."}
              </p>
              {titleNote && <p className="mt-1.5 text-sm text-charcoal">The title wasn&apos;t saved because the database update hasn&apos;t been run yet.</p>}
            </div>

            <fieldset disabled={!editable}>
              <legend className="mb-1.5 block text-sm font-medium text-charcoal">Post to</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(["facebook", "instagram"] as const).map((p) => {
                  const checked = f.platforms.includes(p);
                  const status = connStatus(p);
                  return (
                    <label key={p} className={cn("flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3", checked ? "border-lilac-600 bg-lilac-50" : "border-charcoal/15 bg-white")}>
                      <input type="checkbox" className="mt-1 h-4 w-4 accent-charcoal" checked={checked} onChange={() => togglePlatform(p)} />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-charcoal">{p === "facebook" ? "Facebook" : "Instagram"}</span>
                        <span className="block break-words text-sm text-charcoal/70">
                          {status === "connected" ? accountName(p) ?? "Connected" : status === "expired" ? "Connection expired" : "Not connected — drafts still save"}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </Panel>

          <Panel title="Photo or video" bodyClassName="">
            <MediaSection
              media={media}
              platforms={f.platforms}
              editable={editable}
              busy={uploading}
              onUpload={handleUpload}
              onRemove={handleRemove}
              onInstagramOff={() => update({ platforms: f.platforms.filter((p) => p !== "instagram") })}
              photosAvailable={photosAvailable}
            />
            {mediaError && (
              <p role="alert" className="mx-5 mb-5 rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
                {mediaError}
              </p>
            )}
          </Panel>

          {media && id && (
            <Panel title="Who's pictured" bodyClassName="">
              <PeopleSection postId={id} media={media} reviewed={current.photoPermissionReviewed} editable={editable} onChanged={() => router.refresh()} canConfirm={canConfirmPeople} />
            </Panel>
          )}

          <Panel title="Caption" bodyClassName="flex flex-col gap-4 px-5 pb-5">
            {!f.separate ? (
              <div>
                <label htmlFor="caption" className="sr-only">
                  Caption
                </label>
                <textarea
                  id="caption"
                  className="input min-h-[160px]"
                  value={f.caption}
                  disabled={!editable}
                  placeholder="What families will read"
                  onChange={(e) => update({ caption: e.target.value })}
                />
                <p className={cn("mt-1.5 text-sm", igLength > 2200 ? "font-medium text-charcoal" : "text-charcoal/70")}>
                  {f.caption.length} characters{f.platforms.includes("instagram") ? " · Instagram allows 2,200" : ""}
                </p>
              </div>
            ) : (
              f.platforms.map((p) => (
                <div key={p}>
                  <label htmlFor={`caption-${p}`} className="mb-1.5 block text-sm font-medium text-charcoal">
                    {p === "facebook" ? "Facebook caption" : "Instagram caption"}
                  </label>
                  <textarea
                    id={`caption-${p}`}
                    className="input min-h-[140px]"
                    value={p === "facebook" ? f.captionFacebook : f.captionInstagram}
                    disabled={!editable}
                    onChange={(e) => update(p === "facebook" ? { captionFacebook: e.target.value } : { captionInstagram: e.target.value })}
                  />
                  <p className="mt-1.5 text-sm text-charcoal/70">
                    {(p === "facebook" ? f.captionFacebook : f.captionInstagram).length} characters{p === "instagram" ? " · up to 2,200" : ""}
                  </p>
                </div>
              ))
            )}
            {f.platforms.length > 1 && (
              <label className="flex items-center gap-2 text-sm text-charcoal">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-charcoal"
                  disabled={!editable}
                  checked={f.separate}
                  onChange={(e) =>
                    e.target.checked
                      ? update({
                          separate: true,
                          captionFacebook: f.captionFacebook.trim() && f.captionFacebook !== f.caption ? f.captionFacebook : f.caption,
                          captionInstagram: f.captionInstagram.trim() && f.captionInstagram !== f.caption ? f.captionInstagram : f.caption,
                        })
                      : update({ separate: false, caption: f.captionFacebook || f.caption })
                  }
                />
                Write different versions for Facebook and Instagram
              </label>
            )}
            {aiAvailable && editable && (
              <CaptionAssist
                caption={sharedCaption}
                disabled={!editable}
                onUse={(text) => update(f.separate ? { captionFacebook: text } : { caption: text })}
              />
            )}
          </Panel>

          {editable && (
          <Panel title="Publishing date" bodyClassName="flex flex-col gap-3 px-5 pb-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="planned-date" className="mb-1.5 block text-sm font-medium text-charcoal">
                  Target date
                </label>
                <input
                  id="planned-date"
                  type="date"
                  className="input"
                  disabled={!editable}
                  value={f.plannedDate}
                  min={todayNz}
                  onChange={(e) => update({ plannedDate: e.target.value, plannedTime: f.plannedTime || (e.target.value ? runStartNzTimeOn(e.target.value) : "") })}
                />
              </div>
              <div>
                <label htmlFor="planned-time" className="mb-1.5 block text-sm font-medium text-charcoal">
                  Time
                </label>
                <input id="planned-time" type="time" className="input" disabled={!editable || !f.plannedDate} value={f.plannedTime} onChange={(e) => update({ plannedTime: e.target.value })} />
              </div>
            </div>
            <p className="text-sm text-charcoal/70">
              A date keeps this as a planned draft. Nothing is posted until you choose Review &amp; schedule.
              {scheduledAt && ` If scheduled, it goes out ${nzWindow(expectedPublishWindow(scheduledAt).startIso, expectedPublishWindow(scheduledAt).endIso)} (Earlydesk publishes once a day).`}
            </p>
            {f.plannedDate && editable && (
              <button type="button" className="btn-ghost self-start px-3 py-1.5" onClick={() => update({ plannedDate: "", plannedTime: "" })}>
                Clear date
              </button>
            )}
          </Panel>
          )}
        </div>

        <aside className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-6">
          <Panel title="Preview" bodyClassName="">
            <PostPreview
              platforms={f.platforms}
              captions={{ facebook: captionFor(current, "facebook"), instagram: captionFor(current, "instagram") }}
              accountNames={{ facebook: accountName("facebook"), instagram: accountName("instagram") }}
              media={media}
            />
          </Panel>
          {editable && (
            <Panel title={checks.length === 0 ? "Ready to schedule" : "Still to do"} bodyClassName="px-5 pb-5">
              {checks.length === 0 ? (
                <p className="text-sm text-charcoal/80">Everything&apos;s in place. Review it and schedule when you&apos;re ready.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {checks.map((c) => (
                    <li key={c.key} className="flex gap-2 text-sm text-charcoal">
                      <span aria-hidden="true" className={cn("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", c.group === "accounts" ? "bg-status-attention" : "bg-lilac-600")} />
                      <span>{c.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </aside>
      </div>

      {editable && (
        <div className="sticky bottom-0 z-20 -mx-4 flex flex-col gap-3 border-t border-charcoal/10 bg-white/95 px-4 py-3 backdrop-blur sm:flex-row sm:items-center sm:justify-between md:mx-0 md:rounded-2xl md:border">
          <div className="flex min-w-0 items-center gap-3">
            <SaveStatus state={save.state} />
            {save.error && <p className="text-sm text-charcoal">{save.error}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {id && (
              <button type="button" className="btn-ghost" onClick={() => setDeleteOpen(true)}>
                Delete draft
              </button>
            )}
            <button
              type="button"
              className="btn-secondary"
              disabled={save.state === "saving"}
              onClick={async () => {
                const wasNew = !id;
                const newId = await persist();
                if (wasNew && newId) router.replace(`/marketing/posts/${newId}`, { scroll: false });
              }}
            >
              Save draft
            </button>
            <button type="button" className="btn-primary" disabled={save.state === "saving"} onClick={openReview}>
              Review &amp; schedule
            </button>
          </div>
        </div>
      )}

      {reviewOpen && id && (
        <ReviewModal
          open
          onClose={() => setReviewOpen(false)}
          post={current}
          connections={connections}
          date={f.plannedDate}
          time={f.plannedTime}
          onDateChange={(d, t) => update({ plannedDate: d, plannedTime: t })}
          onSchedule={async () => {
            const postId = await persist();
            if (!postId) return { ok: false, error: "The draft couldn't be saved." };
            const res = await schedulePost(postId);
            if (!res.ok) return res;
            setReviewOpen(false);
            setNotice(`Scheduled. It will go out ${nzWindow(expectedPublishWindow(res.scheduledAt).startIso, expectedPublishWindow(res.scheduledAt).endIso)}.`);
            router.refresh();
            return { ok: true };
          }}
          onPublishNow={async () => {
            const postId = await persist();
            if (!postId) return { ok: false, error: "The draft couldn't be saved." };
            const res = await publishPostNow(postId);
            if (!res.ok) return res;
            setReviewOpen(false);
            setNotice(res.status === "published" ? "Published — links are below." : "Publishing finished with a problem. See the details below.");
            router.refresh();
            return { ok: true };
          }}
        />
      )}

      <Modal open={deleteOpen} onClose={() => setDeleteOpen(false)} title="Delete this draft?">
        <p className="text-sm text-charcoal/80">The draft and its photo or video will be deleted. This can&apos;t be undone.</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => setDeleteOpen(false)}>
            Keep draft
          </button>
          <button
            type="button"
            className="btn-danger"
            onClick={async () => {
              if (!id) return;
              const res = await deleteDraftPost(id);
              if (!res.ok) {
                save.setError(res.error);
                setDeleteOpen(false);
                return;
              }
              clearBackup(id);
              lastSaved.current = snapshot(fRef.current);
              router.push("/marketing/posts");
            }}
          >
            Delete draft
          </button>
        </div>
      </Modal>
    </div>
  );
}
