"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { PostThumb } from "@/components/marketing/post-thumb";
import { postChecks, type PostCheck } from "@/lib/marketing/readiness";
import { captionFor } from "@/lib/marketing/post-state";
import { expectedPublishWindow } from "@/lib/marketing/publish-schedule";
import { nzWallTimeToUtcIso } from "@/lib/marketing/timezone";
import { nzDayTime, nzWindow, fileSizeLabel } from "@/lib/marketing/format";
import { shapeLabel } from "@/lib/marketing/media-validation";
import type { MarketingConnection, MarketingPlatform, MarketingPost } from "@/lib/types";

type Outcome = { ok: true } | { ok: false; error: string; blockers?: PostCheck[] };
const label = (p: MarketingPlatform) => (p === "facebook" ? "Facebook" : "Instagram");

/** The final check before anything is authorised to publish: the real
 * accounts, content, media and Auckland time, plus anything in the way. */
export function ReviewModal({
  open,
  onClose,
  post,
  connections,
  date,
  time,
  onDateChange,
  onSchedule,
  onPublishNow,
}: {
  open: boolean;
  onClose: () => void;
  post: MarketingPost;
  connections: MarketingConnection[];
  date: string;
  time: string;
  onDateChange: (date: string, time: string) => void;
  onSchedule: () => Promise<Outcome>;
  onPublishNow: () => Promise<Outcome>;
}) {
  const [busy, setBusy] = useState<"schedule" | "now" | null>(null);
  const [confirmNow, setConfirmNow] = useState(false);
  const [serverError, setServerError] = useState<{ error: string; blockers?: PostCheck[] } | null>(null);

  const scheduledAt = date ? nzWallTimeToUtcIso(date, time || "09:00") : null;
  const checks = postChecks({ ...post, scheduledAt }, { connections, mode: "schedule", nowMs: Date.now() });
  const nonTiming = checks.filter((c) => c.group !== "timing");
  const shown = serverError?.blockers ?? checks;
  const win = scheduledAt ? expectedPublishWindow(scheduledAt) : null;
  const media = post.media[0] ?? null;

  async function go(kind: "schedule" | "now") {
    setBusy(kind);
    setServerError(null);
    const res = kind === "schedule" ? await onSchedule() : await onPublishNow();
    setBusy(null);
    if (!res.ok) {
      setServerError({ error: res.error, blockers: res.blockers });
      setConfirmNow(false);
    }
  }

  const account = (p: MarketingPlatform) => connections.find((c) => c.platform === (p === "facebook" ? "facebook_page" : "instagram_business"));

  return (
    <Modal open={open} onClose={onClose} title="Review and schedule" size="lg">
      <div className="flex flex-col gap-5">
        <section aria-labelledby="rv-accounts">
          <h3 id="rv-accounts" className="mb-2 text-sm font-semibold text-charcoal">
            Accounts
          </h3>
          <ul className="flex flex-col gap-1.5">
            {post.platforms.map((p) => {
              const c = account(p);
              const ok = c?.status === "connected";
              return (
                <li key={p} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className={`h-2 w-2 rounded-full ${ok ? "bg-status-ready" : "bg-status-action"}`} aria-hidden="true" />
                  <span className="font-medium text-charcoal">{label(p)}</span>
                  <span className="text-charcoal/80">{ok ? c?.externalAccountName ?? "Connected" : c?.status === "expired" ? "Connection expired" : "Not connected"}</span>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="rv-media">
          <h3 id="rv-media" className="mb-2 text-sm font-semibold text-charcoal">
            Photo or video
          </h3>
          {media ? (
            <div className="flex items-center gap-3">
              <PostThumb media={media} className="h-20 w-20" />
              <p className="text-sm text-charcoal/80">
                {[media.mediaType === "image" ? "Photo" : "Video", shapeLabel(media.width, media.height), fileSizeLabel(media.fileSize)].filter(Boolean).join(" · ")}
                <span className="block">
                  {media.taggedChildren.length > 0
                    ? `${media.taggedChildren.length} ${media.taggedChildren.length === 1 ? "child" : "children"} tagged`
                    : post.photoPermissionReviewed
                      ? "No children pictured"
                      : "Who's pictured not confirmed"}
                </span>
              </p>
            </div>
          ) : (
            <p className="text-sm text-charcoal/80">None{post.platforms.includes("facebook") ? " — Facebook will get a text-only post." : "."}</p>
          )}
        </section>

        <section aria-labelledby="rv-content">
          <h3 id="rv-content" className="mb-2 text-sm font-semibold text-charcoal">
            Caption
          </h3>
          <div className="flex flex-col gap-2">
            {post.platforms.map((p) => (
              <div key={p} className="rounded-xl border border-charcoal/10 px-3.5 py-2.5">
                {post.platforms.length > 1 && <p className="mb-1 text-xs font-medium text-charcoal/70">{label(p)}</p>}
                <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-sm text-charcoal">{captionFor(post, p) || "No caption"}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="rv-time">
          <h3 id="rv-time" className="mb-2 text-sm font-semibold text-charcoal">
            When (New Zealand time)
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rv-date" className="mb-1.5 block text-sm font-medium text-charcoal">
                Date
              </label>
              <input id="rv-date" type="date" className="input" value={date} onChange={(e) => onDateChange(e.target.value, time)} />
            </div>
            <div>
              <label htmlFor="rv-timeinput" className="mb-1.5 block text-sm font-medium text-charcoal">
                Time
              </label>
              <input id="rv-timeinput" type="time" className="input" value={time} onChange={(e) => onDateChange(date, e.target.value)} />
            </div>
          </div>
          {win && scheduledAt && (
            <p className="mt-2 text-sm text-charcoal/80">
              Set for {nzDayTime(scheduledAt)}. Earlydesk publishes once a day, so this will go out on <span className="font-medium text-charcoal">{nzWindow(win.startIso, win.endIso)}</span>.
            </p>
          )}
        </section>

        <section aria-labelledby="rv-checks" className="rounded-xl bg-canvas p-3.5">
          <h3 id="rv-checks" className="mb-2 text-sm font-semibold text-charcoal">
            {shown.length === 0 ? "Ready to schedule" : "Before this can be scheduled"}
          </h3>
          {serverError && <p className="mb-2 text-sm font-medium text-charcoal">{serverError.error}</p>}
          {shown.length === 0 ? (
            <p className="text-sm text-charcoal/80">Everything checks out. Scheduling authorises Earlydesk to post this to the accounts above.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {shown.map((c) => (
                <li key={c.key} className="flex gap-2 text-sm text-charcoal">
                  <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-status-action" />
                  {c.message}
                </li>
              ))}
            </ul>
          )}
        </section>

        {confirmNow ? (
          <div className="flex flex-col gap-3 rounded-xl border border-status-action/30 bg-status-actionBg p-3.5">
            <p className="text-sm text-charcoal">This posts to the live Beach Kids accounts straight away. Families will see it immediately.</p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => setConfirmNow(false)}>
                Go back
              </button>
              <button type="button" className="btn-primary" disabled={busy !== null} onClick={() => go("now")}>
                {busy === "now" ? "Publishing…" : "Publish now"}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col-reverse gap-2 border-t border-charcoal/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <button type="button" className="btn-ghost justify-start px-0 text-charcoal/80 sm:px-4" disabled={nonTiming.length > 0 || busy !== null} onClick={() => setConfirmNow(true)}>
              Publish now instead
            </button>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button type="button" className="btn-secondary" onClick={onClose}>
                Keep as draft
              </button>
              <button type="button" className="btn-primary" disabled={checks.length > 0 || busy !== null} onClick={() => go("schedule")}>
                {busy === "schedule" ? "Scheduling…" : "Schedule post"}
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
