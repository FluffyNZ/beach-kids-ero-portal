"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { cancelScheduledPost, resolveStalledPlatform, retryFailedPlatform } from "@/lib/actions/marketing";
import { PostStatePill } from "@/components/marketing/post-state-pill";
import { attentionReason, postState } from "@/lib/marketing/post-state";
import { expectedPublishWindow } from "@/lib/marketing/publish-schedule";
import { nzDayTime, nzWindow } from "@/lib/marketing/format";
import { cn } from "@/lib/utils";
import type { MarketingPlatform, MarketingPost } from "@/lib/types";

const STALLED_MS = 15 * 60000;
const label = (p: MarketingPlatform) => (p === "facebook" ? "Facebook" : "Instagram");

/** What happened to a post on each account, with retry for a failed
 * account only. Shown on the post page once it's scheduled or beyond. */
export function PublishOutcomes({ post, nowMs }: { post: MarketingPost; nowMs: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const state = postState(post, nowMs);
  const reason = attentionReason(post, nowMs);

  async function act(key: string, fn: () => Promise<{ ok: boolean; error?: string; status?: string }>, okText: string) {
    setBusy(key);
    setMessage(null);
    const res = (await fn()) as { ok: boolean; error?: string; status?: string };
    setBusy(null);
    if (!res.ok) setMessage({ tone: "error", text: res.error ?? "That didn't work." });
    else setMessage({ tone: "ok", text: res.status === "failed" ? "It failed again — see the reason below." : okText });
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4 px-5 pb-5">
      <div className="flex flex-wrap items-center gap-2">
        <PostStatePill state={state} />
        {state === "scheduled" && post.scheduledAt && (
          <span className="text-sm text-charcoal/80">
            Set for {nzDayTime(post.scheduledAt)}. Goes out {nzWindow(expectedPublishWindow(post.scheduledAt).startIso, expectedPublishWindow(post.scheduledAt).endIso)}.
          </span>
        )}
        {state === "published" && post.publishedAt && <span className="text-sm text-charcoal/80">Confirmed {nzDayTime(post.publishedAt)}</span>}
      </div>
      {reason && <p className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">{reason}</p>}

      <ul className="divide-y divide-charcoal/10 rounded-xl border border-charcoal/10">
        {post.platforms.map((p) => {
          const r = post.platformResults.find((x) => x.platform === p);
          const stalled = r?.status === "publishing" && r.lastAttemptedAt && nowMs - new Date(r.lastAttemptedAt).getTime() > STALLED_MS;
          const text = !r
            ? "Not attempted"
            : r.status === "pending"
              ? "Waiting for the publishing run"
              : r.status === "publishing"
                ? stalled
                  ? "Stopped part-way — not confirmed"
                  : "Publishing now…"
                : r.status === "published"
                  ? `Published${r.publishedAt ? ` ${nzDayTime(r.publishedAt)}` : ""}`
                  : r.status === "failed"
                    ? "Failed"
                    : "Skipped";
          return (
            <li key={p} className="flex flex-col gap-2 px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm">
                  <span className="font-medium text-charcoal">{label(p)}</span>
                  <span className={cn("ml-2", r?.status === "failed" || stalled ? "font-medium text-charcoal" : "text-charcoal/80")}>{text}</span>
                </span>
                <span className="flex flex-wrap gap-2">
                  {r?.status === "published" && r.externalPermalink && (
                    <a href={r.externalPermalink} target="_blank" rel="noreferrer" className="btn-secondary px-3 py-1.5">
                      View on {label(p)}
                    </a>
                  )}
                  {r?.status === "failed" && (
                    <button type="button" className="btn-primary px-3 py-1.5" disabled={busy !== null} onClick={() => act(`retry-${p}`, () => retryFailedPlatform(post.id, p), `${label(p)} published.`)}>
                      {busy === `retry-${p}` ? "Retrying…" : `Retry ${label(p)} only`}
                    </button>
                  )}
                </span>
              </div>
              {r?.errorMessage && <p className="text-sm text-charcoal/80">{r.errorMessage}</p>}
              {r && r.attemptCount > 1 && <p className="text-xs text-charcoal/70">{r.attemptCount} attempts</p>}
              {stalled && (
                <div className="flex flex-col gap-2 rounded-lg bg-status-attentionBg px-3 py-2.5">
                  <p className="text-sm text-charcoal">Open the Beach Kids {label(p)} account and check whether this post is there, then tell Earlydesk:</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn-secondary px-3 py-1.5" disabled={busy !== null} onClick={() => act(`stall-no-${p}`, () => resolveStalledPlatform(post.id, p, false), "Marked as not posted. You can retry it now.")}>
                      It isn&apos;t there
                    </button>
                    <button type="button" className="btn-ghost px-3 py-1.5" disabled={busy !== null} onClick={() => act(`stall-yes-${p}`, () => resolveStalledPlatform(post.id, p, true), "Marked as published.")}>
                      It&apos;s there
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {post.status === "scheduled" && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-secondary" disabled={busy !== null} onClick={() => act("unschedule", () => cancelScheduledPost(post.id), "Moved back to drafts. Its date is kept as a target date.")}>
            {busy === "unschedule" ? "Moving…" : "Move back to drafts"}
          </button>
          <span className="text-sm text-charcoal/70">To edit it, move it back to drafts first.</span>
        </div>
      )}
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={cn("rounded-xl px-3.5 py-2.5 text-sm text-charcoal", message.tone === "error" ? "bg-status-actionBg" : "bg-status-readyBg")}>
          {message.text}
        </p>
      )}
    </div>
  );
}
