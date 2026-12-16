"use client";

// Moments (Photos stage 3): share a moment from a phone, tablet or computer.
// Tap Add photos (or Take a photo), pick the room, tap who's in them, add a
// caption, Share. Photos upload straight into a private draft as they're
// picked, one at a time, so a dropped connection loses nothing: a failed
// photo shows Retry on its own, and the draft can be finished later.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { StaffAvatar } from "@/components/staff/staff-avatar";
import { CloseIcon } from "@/components/icons";
import { preparePhoto, uploadPrepared, newId, type PreparedPhoto } from "@/components/photos/prepare";
import { addMomentPhoto, discardMoment, removeMomentPhoto, saveMoment, startMoment } from "@/lib/actions/moments";
import { shareTarget } from "@/lib/photos/access";
import type { ComposerContext, ComposerPost } from "@/lib/data/moments";
import { cn } from "@/lib/utils";

type Status = "preparing" | "uploading" | "done" | "failed" | "duplicate" | "unreadable";
type Item = {
  key: string;
  /** The stored photo's id, once it's in the moment. */
  id: string | null;
  status: Status;
  error: string | null;
  thumb: string | null;
  prepared: PreparedPhoto | null;
  /** Who's in this photo when it differs from the moment's list (null = the moment's list). */
  own: string[] | null;
};

const CENTRE = "centre";
const todayLabel = () => new Intl.DateTimeFormat("en-NZ", { weekday: "long", day: "numeric", month: "long", timeZone: "Pacific/Auckland" }).format(new Date());

export function MomentComposer({ ctx, post, backHref, feedHref }: { ctx: ComposerContext; post: ComposerPost | null; backHref: string; feedHref: string }) {
  const router = useRouter();
  const [postId, setPostId] = useState<string | null>(post?.id ?? null);
  const [status, setStatus] = useState(post?.status ?? "draft");
  const startTags = useMemo(() => Array.from(new Set((post?.photos ?? []).flatMap((p) => p.childIds))), [post]);
  // A photo whose tags match the moment's list follows it; any other keeps its own.
  const [items, setItems] = useState<Item[]>(() =>
    (post?.photos ?? []).map((p) => ({ key: p.id, id: p.id, status: "done", error: null, thumb: p.thumbUrl, prepared: null, own: p.childIds.length === startTags.length && startTags.every((c) => p.childIds.includes(c)) ? null : p.childIds }))
  );
  const [children, setChildren] = useState<string[]>(startTags);
  // An existing moment's photos keep their own tags; new photos follow the list.
  const [room, setRoom] = useState<string>(post ? post.roomId ?? CENTRE : ctx.me.usualRoomId ?? (ctx.rooms.length === 1 ? ctx.rooms[0].id : ""));
  const [activity, setActivity] = useState<string | null>(post?.activityId ?? null);
  const [title, setTitle] = useState(post?.title ?? "");
  const [caption, setCaption] = useState(post?.caption ?? "");
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "draft" | "share" | "discard">(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const queue = useRef(Promise.resolve());
  const postRef = useRef<string | null>(postId);
  const childrenRef = useRef(children);
  childrenRef.current = children;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const update = (key: string, patch: Partial<Item>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  const roomId = room && room !== CENTRE ? room : null;
  const a = ctx.access;
  const shareLabel = status === "published" ? "Save changes" : shareTarget(a) === "published" ? "Share" : "Send for review";

  // A gentle warning before leaving with unsaved words or a photo still uploading.
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (dirty || itemsRef.current.some((i) => i.status === "preparing" || i.status === "uploading")) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [dirty]);

  const ensurePost = async (): Promise<string | null> => {
    if (postRef.current) return postRef.current;
    const r = await startMoment(roomId);
    if (!r.ok) {
      setMessage({ tone: "error", text: r.error });
      return null;
    }
    postRef.current = r.id;
    setPostId(r.id);
    // The draft has an address now, so it can be reopened later.
    window.history.replaceState(null, "", `${window.location.pathname}?draft=${r.id}`);
    return r.id;
  };

  const uploadOne = async (key: string) => {
    const it = itemsRef.current.find((i) => i.key === key);
    if (!it?.prepared) return;
    const pid = await ensurePost();
    if (!pid) return update(key, { status: "failed", error: "The moment couldn't be started. Tap Retry." });
    update(key, { status: "uploading", error: null });
    const p = it.prepared;
    const up = await uploadPrepared(p);
    if (!up.ok) return update(key, { status: "failed", error: up.error });
    const r = await addMomentPhoto(pid, { id: p.id, paths: up.paths, hash: p.hash, takenAt: p.takenAt, takenAtSource: p.takenAtSource, width: p.width, height: p.height, sourceType: p.sourceType, sourceName: p.name, childIds: it.own ?? childrenRef.current });
    if (!r.ok) return update(key, { status: "duplicate" in r && r.duplicate ? "duplicate" : "failed", error: r.error });
    update(key, { status: "done", id: r.id, error: null });
  };

  const addFiles = (files: FileList | null) => {
    const list = Array.from(files ?? []);
    if (!list.length) return;
    setMessage(null);
    const fresh: Item[] = list.map(() => ({ key: newId(), id: null, status: "preparing", error: null, thumb: null, prepared: null, own: null }));
    setItems((x) => [...x, ...fresh]);
    // One at a time, so a phone doesn't run out of memory.
    list.forEach((file, i) => {
      const key = fresh[i].key;
      queue.current = queue.current.then(async () => {
        try {
          const p = await preparePhoto(file);
          if (itemsRef.current.some((o) => o.prepared?.hash === p.hash && o.key !== key)) return update(key, { status: "duplicate", error: "Picked twice: this one won't be added.", thumb: p.previewUrl });
          update(key, { prepared: p, thumb: p.previewUrl });
          itemsRef.current = itemsRef.current.map((o) => (o.key === key ? { ...o, prepared: p } : o));
          await uploadOne(key);
        } catch (e) {
          update(key, { status: "unreadable", error: e instanceof Error ? e.message : "This file couldn't be read." });
        }
      });
    });
  };

  const retry = (key: string) => {
    queue.current = queue.current.then(() => uploadOne(key));
  };
  const retryAll = () => itemsRef.current.filter((i) => i.status === "failed").forEach((i) => retry(i.key));

  const remove = async (it: Item) => {
    if (it.id && postRef.current) {
      const r = await removeMomentPhoto(postRef.current, it.id);
      if (!r.ok) return setMessage({ tone: "error", text: r.error });
    }
    setItems((x) => x.filter((i) => i.key !== it.key));
    if (editing === it.key) setEditing(null);
  };

  const pending = items.filter((i) => i.status === "preparing" || i.status === "uploading").length;
  const failed = items.filter((i) => i.status === "failed").length;
  const ready = items.filter((i) => i.status === "done" && i.id);

  const save = async (action: "draft" | "share") => {
    setMessage(null);
    if (action === "share" && !ready.length) return setMessage({ tone: "error", text: "Add at least one photo first." });
    if (action === "share" && room === "") return setMessage({ tone: "error", text: "Choose the room (or Centre-wide)." });
    const pid = await ensurePost();
    if (!pid) return;
    setBusy(action);
    const r = await saveMoment({
      postId: pid,
      title,
      caption,
      roomId,
      activityId: activity,
      photos: ready.map((i) => ({ id: i.id!, childIds: i.own ?? children })),
      action: status === "published" && action === "share" ? "save" : action,
    });
    setBusy(null);
    if (!r.ok) return setMessage({ tone: "error", text: r.error });
    setDirty(false);
    setStatus(r.status as typeof status);
    if (action === "draft") {
      setMessage({ tone: "ok", text: "Saved as a draft. Only you can see it. Find it under Your drafts to finish it later." });
      return;
    }
    router.push(`${feedHref}${feedHref.includes("?") ? "&" : "?"}shared=${r.status}`);
    router.refresh();
  };

  const discard = async () => {
    if (!postRef.current) return router.push(backHref);
    if (!window.confirm("Throw this draft away? Its photos go to Recently deleted.")) return;
    setBusy("discard");
    const r = await discardMoment(postRef.current);
    setBusy(null);
    if (!r.ok) return setMessage({ tone: "error", text: r.error });
    setDirty(false);
    router.push(backHref);
    router.refresh();
  };

  // Children: those in the chosen room first, then (on request) the rest the login can tag.
  const q = search.trim().toLowerCase();
  const inRoom = ctx.children.filter((c) => !roomId || c.roomId === roomId);
  const others = ctx.children.filter((c) => roomId && c.roomId !== roomId);
  const match = (c: { name: string }) => !q || c.name.toLowerCase().includes(q);
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const editItem = items.find((i) => i.key === editing) ?? null;
  const nameOf = (id: string) => ctx.children.find((c) => c.id === id)?.name ?? "A child";

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 pb-28" data-composer>
      <div className="flex items-center justify-between gap-3">
        <Link href={backHref} className="btn-ghost -ml-2 px-2 text-sm" data-composer-back>
          ← Back
        </Link>
        <h1 className="text-lg font-semibold text-charcoal">{post ? (status === "published" ? "Edit moment" : "Your draft") : "Share a moment"}</h1>
        <span className="w-16" />
      </div>

      <div className="flex items-center gap-3" data-composer-author>
        <StaffAvatar fullName={ctx.me.name} photoUrl={ctx.me.photoUrl} size="list" decorative />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-charcoal">{ctx.me.name}</p>
          <p className="text-xs text-charcoal/60">{todayLabel()}</p>
        </div>
        <span className="ml-auto rounded-full bg-sand-100 px-2.5 py-1 text-xs font-medium text-charcoal/70" data-composer-status>
          {status === "published" ? "Published" : status === "submitted" ? "Waiting for review" : "Private draft"}
        </span>
      </div>

      {/* Photos */}
      <section aria-labelledby="c-photos" className="flex flex-col gap-3">
        <h2 id="c-photos" className="sr-only">
          Photos
        </h2>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn-primary min-h-[56px] text-base" onClick={() => pick.current?.click()} data-add-photos>
            Add photos
          </button>
          <button type="button" className="btn-secondary min-h-[56px] text-base" onClick={() => camera.current?.click()} data-take-photo>
            Take a photo
          </button>
        </div>
        <input ref={pick} type="file" accept="image/*,.heic,.heif" multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} data-composer-input />
        <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} data-composer-camera />
        {items.length > 0 && (
          <>
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4" data-composer-photos>
              {items.map((it) => {
                const tags = it.own ?? children;
                return (
                  <li key={it.key} className="relative" data-composer-photo={it.status}>
                    <button
                      type="button"
                      onClick={() => (a.tag && it.status === "done" ? setEditing(it.key) : undefined)}
                      className={cn("relative block aspect-square w-full overflow-hidden rounded-xl bg-sand-100", editing === it.key && "ring-4 ring-lilac-700")}
                      aria-label={it.status === "done" ? `Photo, ${tags.length ? `${tags.length} ${tags.length === 1 ? "child" : "children"} tagged` : "no children tagged"}${a.tag ? ". Tap to change who's in it" : ""}` : `Photo: ${it.status}`}
                    >
                      {it.thumb && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={it.thumb} alt="" className={cn("h-full w-full object-cover", it.status !== "done" && "opacity-60")} />
                      )}
                      {(it.status === "preparing" || it.status === "uploading") && (
                        <span className="absolute inset-0 flex items-center justify-center bg-white/40 text-xs font-semibold text-charcoal">{it.status === "preparing" ? "Getting ready…" : "Uploading…"}</span>
                      )}
                      {it.status === "done" && a.tag && (
                        <span className="absolute bottom-1 left-1 rounded-full bg-charcoal/75 px-1.5 py-0.5 text-[11px] font-semibold text-white" data-photo-tags={tags.length}>
                          {tags.length ? `${tags.length} tagged` : "No one"}
                          {it.own ? " ✎" : ""}
                        </span>
                      )}
                    </button>
                    {(it.status === "failed" || it.status === "unreadable" || it.status === "duplicate") && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-xl bg-white/85 p-1 text-center" role="alert">
                        <span className="text-[11px] leading-tight text-charcoal">{it.error}</span>
                        {it.status === "failed" && (
                          <button type="button" className="rounded-full bg-charcoal px-3 py-1 text-xs font-semibold text-white" onClick={() => retry(it.key)} data-retry>
                            Retry
                          </button>
                        )}
                      </div>
                    )}
                    {it.status !== "preparing" && it.status !== "uploading" && (
                      <button type="button" onClick={() => void remove(it)} className="absolute -right-1.5 -top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-white text-charcoal shadow ring-1 ring-charcoal/10" aria-label="Remove this photo" data-remove-photo>
                        <CloseIcon className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-charcoal/60" aria-live="polite" data-composer-progress>
              {pending ? `${pending} still uploading. You can keep going.` : `${ready.length} photo${ready.length === 1 ? "" : "s"} ready.`}
              {failed > 0 && (
                <>
                  {" "}
                  {failed} didn&apos;t upload.{" "}
                  <button type="button" className="font-semibold text-lilac-700 underline" onClick={retryAll} data-retry-all>
                    Retry all
                  </button>
                </>
              )}
            </p>
          </>
        )}
      </section>

      {/* Room */}
      <fieldset>
        <legend className="label">Room</legend>
        <div className="flex flex-wrap gap-2" data-composer-rooms>
          {[...ctx.rooms, { id: CENTRE, name: "Centre-wide" }].map((r) => (
            <button
              key={r.id}
              type="button"
              aria-pressed={room === r.id}
              onClick={() => { setRoom(r.id); setDirty(true); }}
              className={cn("min-h-[44px] rounded-full border px-4 text-sm font-medium", room === r.id ? "border-charcoal bg-charcoal text-white" : "border-charcoal/20 bg-white text-charcoal")}
              data-room={r.name}
            >
              {r.name}
            </button>
          ))}
        </div>
      </fieldset>

      {/* Children */}
      {a.tag ? (
        <fieldset data-composer-children>
          <legend className="label">Who&apos;s in these photos</legend>
          {children.length > 0 && (
            <ul className="mb-2 flex flex-wrap gap-1.5" aria-label="Tagged">
              {children.map((id) => (
                <li key={id}>
                  <button type="button" className="flex items-center gap-1 rounded-full bg-lilac-100 px-3 py-1.5 text-sm font-medium text-lilac-700" onClick={() => { setChildren((x) => toggle(x, id)); setDirty(true); }} aria-label={`Untag ${nameOf(id)}`} data-tagged={nameOf(id)}>
                    {nameOf(id)} <CloseIcon className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <input className="input mb-2" type="search" placeholder="Find a child" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Find a child" data-child-search />
          <ul className="flex flex-wrap gap-1.5" data-child-choices>
            {[...inRoom.filter(match), ...(showAll || q ? others.filter(match) : [])].map((c) => {
              const on = children.includes(c.id);
              return (
                <li key={c.id}>
                  <button type="button" aria-pressed={on} onClick={() => { setChildren((x) => toggle(x, c.id)); setDirty(true); }} className={cn("min-h-[40px] rounded-full border px-3 text-sm", on ? "border-lilac-700 bg-lilac-700 text-white" : "border-charcoal/15 bg-white text-charcoal")} data-child={c.name}>
                    {c.name}
                  </button>
                </li>
              );
            })}
          </ul>
          {roomId && others.length > 0 && !q && (
            <button type="button" className="mt-2 text-sm font-medium text-lilac-700" onClick={() => setShowAll((v) => !v)} data-more-children>
              {showAll ? "Only this room" : `Children in other rooms (${others.length})`}
            </button>
          )}
          {ctx.children.length === 0 && <p className="text-sm text-charcoal/60">No children to tag in your rooms.</p>}
          {items.some((i) => i.own) && <p className="mt-2 text-xs text-charcoal/60">Photos marked ✎ have their own list.</p>}
        </fieldset>
      ) : (
        <p className="rounded-xl bg-sand-100 px-3 py-2 text-sm text-charcoal/70">Tagging children isn&apos;t switched on for your login.</p>
      )}

      {/* Activity */}
      {ctx.activities.length > 0 && (
        <fieldset>
          <legend className="label">Activity (optional)</legend>
          <div className="flex flex-wrap gap-1.5" data-composer-activities>
            {ctx.activities.map((x) => (
              <button key={x.id} type="button" aria-pressed={activity === x.id} onClick={() => { setActivity(activity === x.id ? null : x.id); setDirty(true); }} className={cn("min-h-[40px] rounded-full border px-3 text-sm", activity === x.id ? "border-charcoal bg-charcoal text-white" : "border-charcoal/15 bg-white text-charcoal")} data-activity={x.name}>
                {x.name}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <div>
        <label className="label" htmlFor="m-title">
          Title (optional)
        </label>
        <input id="m-title" className="input" value={title} maxLength={200} onChange={(e) => { setTitle(e.target.value); setDirty(true); }} placeholder="e.g. Building a hut" />
      </div>
      <div>
        <label className="label" htmlFor="m-caption">
          Caption (optional)
        </label>
        <textarea id="m-caption" className="input min-h-[110px]" value={caption} maxLength={4000} onChange={(e) => { setCaption(e.target.value); setDirty(true); }} placeholder="What happened? What were they learning?" />
      </div>

      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={cn("rounded-xl px-3 py-2 text-sm", message.tone === "error" ? "bg-status-actionBg text-status-action" : "bg-status-readyBg text-charcoal")} data-composer-message>
          {message.text}
        </p>
      )}
      <p className="text-xs text-charcoal/60">
        {status === "published"
          ? "This moment is in the feed. Changes show straight away."
          : shareTarget(a) === "published"
            ? "Shared moments go in the Moments feed for staff in that room. Nothing goes to families."
            : "A manager checks moments before they go in the Moments feed. Nothing goes to families."}
      </p>
      {postId && status === "draft" && (
        <button type="button" className="self-start text-sm font-medium text-status-action" onClick={discard} disabled={busy !== null} data-discard>
          Throw this draft away
        </button>
      )}

      {/* Save bar: sticky at the bottom, thumb-sized */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-charcoal/10 bg-white/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur" data-save-bar>
        <div className="mx-auto flex w-full max-w-2xl gap-2">
          {status !== "published" && (
            <button type="button" className="btn-secondary min-h-[52px] flex-1" disabled={busy !== null || pending > 0} onClick={() => save("draft")} data-save-draft>
              {busy === "draft" ? "Saving…" : "Save draft"}
            </button>
          )}
          <button type="button" className="btn-primary min-h-[52px] flex-[2]" disabled={busy !== null || pending > 0 || !ready.length} onClick={() => save("share")} data-share>
            {busy === "share" ? "Saving…" : pending ? "Uploading…" : shareLabel}
          </button>
        </div>
      </div>

      {/* Who's in one photo */}
      {editItem && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-charcoal/40 sm:items-center" role="dialog" aria-modal="true" aria-label="Who's in this photo" onClick={() => setEditing(null)} data-photo-sheet>
          <div className="max-h-[80vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start gap-3">
              {editItem.thumb && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={editItem.thumb} alt="" className="h-20 w-20 rounded-xl object-cover" />
              )}
              <div className="flex-1">
                <p className="font-semibold text-charcoal">Who&apos;s in this photo</p>
                <p className="text-xs text-charcoal/60">{editItem.own ? "Its own list." : "Same as the moment's list. Change it for just this photo."}</p>
              </div>
              <button type="button" className="rounded-lg p-2" onClick={() => setEditing(null)} aria-label="Done">
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>
            <ul className="mt-3 flex flex-wrap gap-1.5">
              {Array.from(new Set([...children, ...(editItem.own ?? []), ...inRoom.map((c) => c.id)])).map((id) => {
                const on = (editItem.own ?? children).includes(id);
                return (
                  <li key={id}>
                    <button type="button" aria-pressed={on} onClick={() => { update(editItem.key, { own: toggle(editItem.own ?? children, id) }); setDirty(true); }} className={cn("min-h-[40px] rounded-full border px-3 text-sm", on ? "border-lilac-700 bg-lilac-700 text-white" : "border-charcoal/15 text-charcoal")} data-sheet-child={nameOf(id)}>
                      {nameOf(id)}
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="mt-4 flex justify-between gap-2">
              {editItem.own ? (
                <button type="button" className="btn-ghost text-sm" onClick={() => update(editItem.key, { own: null })}>
                  Use the moment&apos;s list
                </button>
              ) : (
                <span />
              )}
              <button type="button" className="btn-primary" onClick={() => setEditing(null)} data-sheet-done>
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
