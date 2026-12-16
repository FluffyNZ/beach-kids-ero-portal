"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { confirmPeopleAccountedFor, searchMarketingChildren, setMediaChildConsentConfirmed, setNoChildrenPictured, tagChildOnMedia, untagChildFromMedia } from "@/lib/actions/marketing";
import { cn } from "@/lib/utils";
import type { MarketingPostMedia } from "@/lib/types";

type Result = { ok: true } | { ok: false; error: string };

function PermissionNote({ consent }: { consent: boolean | null }) {
  if (consent === true) return <span className="text-sm text-charcoal/80" data-facebook-permission="yes">Facebook photos: Yes</span>;
  if (consent === false)
    return (
      <span className="rounded-full bg-status-action px-2 py-0.5 text-xs font-semibold text-white" data-facebook-permission="no">
        Facebook photos: No
      </span>
    );
  return <span className="text-sm text-charcoal/80" data-facebook-permission="none">Facebook photos: Not recorded — can&apos;t be used</span>;
}

/** Who can be identified in the photo or video. Permission always comes
 * from the child's profile — uploading or tagging never counts as consent. */
export function PeopleSection({
  postId,
  media,
  reviewed,
  editable,
  onChanged,
  canConfirm = false,
}: {
  postId: string;
  media: MarketingPostMedia;
  reviewed: boolean;
  editable: boolean;
  onChanged: () => void;
  /** Can confirm "everyone pictured is accounted for" (Approve external sharing). */
  canConfirm?: boolean;
}) {
  const tags = media.taggedChildren;
  const noChildren = reviewed && tags.length === 0;
  const [mode, setMode] = useState<"none" | "children" | null>(tags.length > 0 ? "children" : noChildren ? "none" : null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ id: string; full_name: string; marketing_photo_consent: boolean | null }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (tags.length > 0) setMode("children");
  }, [tags.length]);

  useEffect(() => {
    if (mode !== "children" || query.trim().length < 2) {
      setResults([]);
      return;
    }
    let live = true;
    const t = setTimeout(async () => {
      const found = await searchMarketingChildren(query);
      if (live) setResults(found.filter((c) => !tags.some((x) => x.childId === c.id)).slice(0, 8));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query, mode, tags]);

  async function run(fn: () => Promise<Result>) {
    setBusy(true);
    setError(null);
    const res = await fn();
    setBusy(false);
    if (!res.ok) setError(res.error);
    else onChanged();
    return res.ok;
  }

  return (
    <div className="flex flex-col gap-4 px-5 pb-5">
      <p className="text-sm text-charcoal/80">
        Uploading or tagging a child never counts as permission. Earlydesk uses each child&apos;s “Facebook photos” answer (Yes / No) on their record — newsletter or other image permissions don&apos;t count, and children who can be identified can&apos;t go to Instagram.
      </p>
      <fieldset disabled={!editable || busy} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <legend className="sr-only">Are any children pictured?</legend>
        {(
          [
            ["none", "No children pictured", "Artwork, the building or staff only — no child can be identified."],
            ["children", "Children are pictured", "Tag each child who can be identified."],
          ] as const
        ).map(([value, title, body]) => (
          <label
            key={value}
            className={cn("flex cursor-pointer gap-3 rounded-xl border px-3.5 py-3", mode === value ? "border-lilac-600 bg-lilac-50" : "border-charcoal/15 bg-white")}
          >
            <input
              type="radio"
              name={`people-${media.id}`}
              className="mt-1 accent-charcoal"
              checked={mode === value}
              onChange={async () => {
                if (value === "none") {
                  if (await run(() => setNoChildrenPictured(postId, true))) setMode("none");
                } else {
                  setMode("children");
                  if (reviewed && tags.length === 0) await run(() => setNoChildrenPictured(postId, false));
                }
              }}
            />
            <span>
              <span className="block text-sm font-medium text-charcoal">{title}</span>
              <span className="block text-sm text-charcoal/70">{body}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {mode === "children" && (
        <div className="flex flex-col gap-3">
          {editable && (
            <div>
              <label htmlFor={`child-search-${media.id}`} className="mb-1.5 block text-sm font-medium text-charcoal">
                Tag a child
              </label>
              <input
                id={`child-search-${media.id}`}
                className="input"
                placeholder="Type at least two letters of their name"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoComplete="off"
              />
              {results.length > 0 && (
                <ul className="mt-2 divide-y divide-charcoal/10 rounded-xl border border-charcoal/10 bg-white">
                  {results.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-charcoal">{c.full_name}</span>
                        <PermissionNote consent={c.marketing_photo_consent} />
                      </span>
                      <button
                        type="button"
                        className="btn-secondary px-3 py-1"
                        disabled={busy}
                        onClick={async () => {
                          if (await run(() => tagChildOnMedia(media.id, postId, c.id))) {
                            setQuery("");
                            setResults([]);
                          }
                        }}
                      >
                        Tag
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {tags.length === 0 ? (
            <p className="text-sm text-charcoal/70">No children tagged yet.</p>
          ) : (
            <ul className="divide-y divide-charcoal/10 rounded-xl border border-charcoal/10" aria-label="Tagged children">
              {tags.map((t) => (
                <li key={t.childId ?? "unknown"} className="flex flex-col gap-2 px-3.5 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-charcoal">{t.childName ?? "Child no longer on file"}</span>
                      <PermissionNote consent={t.currentConsent} />
                    </span>
                    {editable && t.childId && (
                      <button type="button" className="btn-ghost px-2.5 py-1" disabled={busy} onClick={() => run(() => untagChildFromMedia(media.id, t.childId!, postId))}>
                        Untag
                      </button>
                    )}
                  </div>
                  {t.currentConsent === true ? (
                    <label className="flex items-center gap-2 text-sm text-charcoal">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-charcoal"
                        disabled={!editable || busy || !t.childId}
                        checked={t.consentConfirmed}
                        onChange={(e) => run(() => setMediaChildConsentConfirmed(media.id, t.childId!, postId, e.target.checked))}
                      />
                      I&apos;ve checked {t.childName?.split(" ")[0] ?? "this child"} can appear in this post
                    </label>
                  ) : t.currentConsent === false ? (
                    <p className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-charcoal">This child can&apos;t appear in public posts. Choose another photo.</p>
                  ) : (
                    <p className="rounded-lg bg-status-attentionBg px-3 py-2 text-sm text-charcoal">
                      Check with the family, then record it on{" "}
                      {t.childId ? (
                        <Link href={`/children/${t.childId}?tab=health`} target="_blank" className="font-medium text-lilac-700 underline underline-offset-4">
                          their profile
                        </Link>
                      ) : (
                        "their profile"
                      )}
                      . This post can&apos;t be scheduled until then.
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {media.photoId && media.gallery && (
        <div className="rounded-xl bg-lilac-50 px-3.5 py-2.5 text-sm text-charcoal" data-gallery-note>
          {media.gallery.deleted ? (
            <p>This photo has been deleted from Photos. Choose another photo.</p>
          ) : (
            <>
              <p>From Photos{media.gallery.children.length ? `: tagged there as ${media.gallery.children.map((c) => c.name).join(", ")}` : ""}. Photos is checked again just before publishing, so a child tagged there later holds this post back.</p>
              {media.gallery.children
                .filter((c) => !tags.some((t) => t.childId === c.id))
                .map((c) => (
                  <p key={c.id} className="mt-1 flex flex-wrap items-center gap-2" data-gallery-untagged={c.id}>
                    <span className="font-medium text-status-action">{c.name} is tagged in Photos but not here.</span>
                    {editable && (
                      <button type="button" className="btn-secondary px-2.5 py-1" disabled={busy} onClick={() => run(() => tagChildOnMedia(media.id, postId, c.id))}>
                        Tag {c.name.split(" ")[0]}
                      </button>
                    )}
                  </p>
                ))}
            </>
          )}
        </div>
      )}

      {tags.length > 0 && (
        <div className="rounded-xl border border-charcoal/15 px-3.5 py-3" data-people-accounted={media.peopleConfirmedAt ? "yes" : "no"}>
          {media.peopleConfirmedAt === undefined ? (
            <p className="text-sm text-charcoal/80">Confirming that everyone pictured is accounted for needs the latest database update (migration 0126).</p>
          ) : (
            <label className="flex items-start gap-2 text-sm text-charcoal">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-charcoal"
                disabled={!editable || busy || !canConfirm}
                checked={Boolean(media.peopleConfirmedAt)}
                onChange={(e) => run(() => confirmPeopleAccountedFor(postId, media.id, e.target.checked))}
                data-confirm-accounted
              />
              <span>
                <span className="block font-medium">Every child who can be identified is tagged above</span>
                <span className="block text-charcoal/70">
                  {canConfirm ? "Check the whole photo, including the background. Tagging a child again or untagging one means confirming again." : "Someone with “Approve external sharing” for photos needs to confirm this."}
                </span>
              </span>
            </label>
          )}
        </div>
      )}

      {mode === null && <p className="text-sm text-charcoal/70">Choose one before this post can be scheduled.</p>}
      {error && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
          {error}
        </p>
      )}
    </div>
  );
}
