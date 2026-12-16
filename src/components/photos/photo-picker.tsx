"use client";

// Photos (stage 4): "Choose from Photos". One picker for every place a
// gallery photo can be used: emails, newsletters, centre notices, birthday
// emails, marketing posts, and (ready for later) learning stories and
// planning. It shows what each photo can be used for here, from every
// tagged child's recorded permission, and won't let a photo be chosen
// when someone in it hasn't said yes.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { choosePickerPhoto, photoPickerSetup, searchPickerPhotos, type ChosenPhoto, type PickerFilters, type PickerItem, type PickerSetup } from "@/lib/actions/photo-picker";
import { PICKER_USES, type PickChild, type PickerUse, type PickState } from "@/lib/photos/uses";
import { cn } from "@/lib/utils";

const STATE_STYLE: Record<PickState, string> = {
  allowed: "bg-status-readyBg text-status-ready",
  check: "bg-status-attentionBg text-charcoal",
  blocked: "bg-status-actionBg text-status-action",
};
const STATE_WORD: Record<PickState, string> = { allowed: "Can use", check: "Check who's in it", blocked: "Can't use" };
const CHILD_WORD: Record<PickChild["state"], string> = { approved: "Yes", declined: "No", not_recorded: "Not recorded", not_set_up: "Not set up", own: "Their own photo" };

const nzToday = () => new Date(Date.now() + 13 * 3600_000).toISOString().slice(0, 10);
function yearAgo(): string {
  const d = new Date(`${nzToday()}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() - 1);
  return d.toISOString().slice(0, 10);
}
const fmt = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function PhotoPickerDialog({
  uses,
  child = null,
  title = "Choose from Photos",
  recordTab,
  defaultTab,
  onClose,
  onChosen,
}: {
  uses: PickerUse[];
  /** The child this is about (a birthday email): their photos, and their own family's exemption. */
  child?: { id: string; name: string } | null;
  title?: string;
  /** Extra source, e.g. the child's profile and learning story photos. */
  recordTab?: { label: string; content: React.ReactNode };
  defaultTab?: "photos" | "record";
  onClose: () => void;
  onChosen: (photo: ChosenPhoto) => void | Promise<void>;
}) {
  const [setup, setSetup] = useState<PickerSetup | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [tab, setTab] = useState<"photos" | "record">(defaultTab ?? "photos");
  const [range, setRange] = useState<"year" | "all">("year");
  const [filters, setFilters] = useState<PickerFilters>({ onlyAllowed: true });
  const [items, setItems] = useState<PickerItem[]>([]);
  const [next, setNext] = useState<{ takenAt: string; id: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<PickerItem | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const usesKey = uses.join(",");
  const info = uses.map((u) => PICKER_USES[u]);

  useEffect(() => {
    let live = true;
    photoPickerSetup({ childId: child?.id ?? null }).then((r) => {
      if (!live) return;
      if (r.ok) {
        setSetup(r.setup);
        // A birthday with no tagged photos yet: start on their record.
        if (!defaultTab && recordTab && child && r.setup.child && r.setup.child.tagged === 0) setTab("record");
      } else {
        setSetupError(r.error);
        if (recordTab) setTab("record");
      }
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [child?.id]);

  const effective: PickerFilters = useMemo(() => {
    if (!child) return filters;
    const start = setup?.child?.startDate ?? null;
    return { ...filters, child: child.id, from: range === "year" ? yearAgo() : start, to: null };
  }, [filters, child, range, setup?.child?.startDate]);
  const key = JSON.stringify([effective, usesKey]);

  const load = useCallback(
    async (cursor: { takenAt: string; id: string } | null) => {
      setLoading(true);
      setError(null);
      const r = await searchPickerPhotos({ uses, ownChildId: child?.id ?? null, filters: effective, cursor });
      setLoading(false);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setItems((old) => (cursor ? [...old, ...r.page.items] : r.page.items));
      setNext(r.page.next);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key]
  );

  useEffect(() => {
    if (!setup || tab !== "photos") return;
    setSelected(null);
    void load(null);
  }, [load, setup, tab]);

  async function useIt(item: PickerItem) {
    setChoosing(true);
    setError(null);
    const r = await choosePickerPhoto({ photoId: item.id, uses, ownChildId: child?.id ?? null });
    if (!r.ok) {
      setError(r.error);
      setChoosing(false);
      return;
    }
    try {
      await onChosen(r.photo);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That photo couldn't be added.");
      setChoosing(false);
    }
  }

  const set = (patch: Partial<PickerFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const select = "h-9 rounded-lg border border-charcoal/15 bg-white px-2 text-sm text-charcoal";

  return (
    <Modal open onClose={() => (choosing ? undefined : onClose())} title={title} size="lg">
      <div className="flex flex-col gap-3 text-sm text-charcoal" data-photo-picker={usesKey}>
        <p className="text-charcoal/70" data-picker-rule>
          {child && uses.every((u) => PICKER_USES[u].ownChild)
            ? `${child.name}'s own photos can go to their family. Any other child tagged in a photo needs a recorded yes for images in whānau newsletters.`
            : `${info.length === 1 ? `For ${info[0].label.toLowerCase()}: ${info[0].permissionLabel}.` : `For ${info.map((i) => i.label).join(" and ")}: ${info.map((i) => i.permissionLabel).join("; ")}.`} Every child tagged in a photo needs a recorded yes.`}{" "}
          Choosing one adds a resized copy here only; the photo stays private in Photos.
        </p>

        {recordTab && (
          <div className="flex gap-1" role="tablist" aria-label="Where from">
            {(
              [
                ["photos", "Photos"],
                ["record", recordTab.label],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={cn("rounded-full px-3 py-1.5 text-xs font-medium", tab === k ? "bg-charcoal text-white" : "bg-white text-charcoal ring-1 ring-charcoal/15")} onClick={() => setTab(k)} data-picker-tab={k}>
                {label}
              </button>
            ))}
          </div>
        )}

        {tab === "record" && recordTab ? (
          recordTab.content
        ) : setupError ? (
          <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2">
            {setupError}
          </p>
        ) : !setup ? (
          <p>Loading…</p>
        ) : (
          <>
            {child && (
                <div className="flex flex-wrap gap-1" role="group" aria-label="When">
                  {(
                    [
                      ["year", "Last 12 months"],
                      ["all", setup.child?.startDate ? `All their time here (since ${fmt(setup.child.startDate)})` : "All their time here"],
                    ] as const
                  ).map(([k, label]) => (
                    <button key={k} type="button" aria-pressed={range === k} className={cn("rounded-full px-3 py-1.5 text-xs font-medium", range === k ? "bg-lilac-600 text-white" : "bg-white ring-1 ring-charcoal/15")} onClick={() => setRange(k)} data-picker-range={k}>
                      {label}
                    </button>
                  ))}
                </div>
            )}
            {(() => {
              const n = [filters.child, filters.room, filters.album, filters.activity, filters.from, filters.to].filter(Boolean).length;
              return (
                <button type="button" className="self-start rounded-full bg-white px-3 py-1.5 text-xs font-medium ring-1 ring-charcoal/15 sm:hidden" aria-expanded={showFilters} onClick={() => setShowFilters((v) => !v)} data-picker-filters-toggle>
                  {showFilters ? "Hide filters" : "Filters"}
                  {n ? ` (${n})` : ""}
                </button>
              );
            })()}
            <div className={cn("flex-wrap items-end gap-2", showFilters ? "flex" : "hidden sm:flex")} data-picker-filters>
              {!child && (
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-charcoal/70">Child</span>
                  <select className={select} value={filters.child ?? ""} onChange={(e) => set({ child: e.target.value || null })} data-picker-child>
                    <option value="">Any child</option>
                    {setup.children
                      .slice()
                      .sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active"))
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.status !== "active" ? " (left)" : ""}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-charcoal/70">Room</span>
                <select className={select} value={filters.room ?? ""} onChange={(e) => set({ room: e.target.value || null })} data-picker-room>
                  <option value="">Any room</option>
                  {setup.rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-charcoal/70">Album</span>
                <select className={select} value={filters.album ?? ""} onChange={(e) => set({ album: e.target.value || null })} data-picker-album>
                  <option value="">Any album</option>
                  {setup.albums.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-charcoal/70">Activity</span>
                <select className={select} value={filters.activity ?? ""} onChange={(e) => set({ activity: e.target.value || null })} data-picker-activity>
                  <option value="">Any activity</option>
                  {setup.activities.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </label>
              {!child && (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-charcoal/70">From</span>
                    <input type="date" className={select} value={filters.from ?? ""} onChange={(e) => set({ from: e.target.value || null })} data-picker-from />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-charcoal/70">To</span>
                    <input type="date" className={select} value={filters.to ?? ""} onChange={(e) => set({ to: e.target.value || null })} data-picker-to />
                  </label>
                </>
              )}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="accent-charcoal" checked={Boolean(filters.onlyAllowed)} onChange={(e) => set({ onlyAllowed: e.target.checked })} data-picker-only-allowed />
              <span>Only photos that can be used {child ? "in this email" : `for ${info.map((i) => i.label).join(" and ")}`}</span>
            </label>

            {error && (
              <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2" data-picker-error>
                {error}
              </p>
            )}
            {!loading && items.length === 0 && !error && (
              <p className="rounded-xl bg-sand-100 px-3 py-2" data-picker-empty>
                {child ? `No photos of ${child.name} ${range === "year" ? "in the last 12 months" : "yet"}` : "No photos match"}
                {filters.onlyAllowed ? " that can be used here" : ""}.{filters.onlyAllowed ? " Untick “Only photos that can be used” to see why others can't." : ""}
              </p>
            )}
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4" data-picker-grid>
              {items.map((it) => (
                <li key={it.id}>
                  <button
                    type="button"
                    className={cn("group relative block w-full overflow-hidden rounded-xl ring-1 ring-charcoal/10 hover:ring-2 hover:ring-lilac-500", selected?.id === it.id && "ring-2 ring-lilac-600")}
                    onClick={() => setSelected(it)}
                    aria-pressed={selected?.id === it.id}
                    data-picker-photo={it.id}
                    data-picker-state={it.verdict.state}
                  >
                    {it.thumbUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={it.thumbUrl} alt={it.activity ? `${it.activity}, ${fmt(it.takenOn)}` : `Photo from ${fmt(it.takenOn)}`} className={cn("aspect-square w-full object-cover", it.verdict.state === "blocked" && "opacity-60")} loading="lazy" />
                    ) : (
                      <div className="aspect-square w-full bg-charcoal/10" />
                    )}
                    <span className={cn("absolute left-1 top-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold", STATE_STYLE[it.verdict.state])}>{STATE_WORD[it.verdict.state]}</span>
                    <span className="absolute inset-x-0 bottom-0 truncate bg-white/90 px-1.5 py-0.5 text-left text-[11px]">{fmt(it.takenOn)}</span>
                  </button>
                </li>
              ))}
            </ul>
            {loading && <p className="text-charcoal/60">Loading…</p>}
            {next && !loading && (
              <button type="button" className="btn-secondary self-center px-3 py-1.5" onClick={() => void load(next)} data-picker-more>
                Show more
              </button>
            )}

            {selected && (
              <div className="sticky bottom-0 -mx-1 flex flex-col gap-2 rounded-xl border border-charcoal/10 bg-white p-3 shadow-card" data-picker-selected={selected.verdict.state}>
                <div className="flex items-start gap-3">
                  {selected.thumbUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={selected.thumbUrl} alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {fmt(selected.takenOn)}
                      {selected.activity ? ` · ${selected.activity}` : ""}
                    </p>
                    <p className="text-charcoal/70">{selected.verdict.text}</p>
                    {selected.verdict.children.length > 0 && (
                      <ul className="mt-1 flex flex-wrap gap-1" data-picker-children>
                        {selected.verdict.children.map((c) => (
                          <li key={c.id} className={cn("rounded-full px-2 py-0.5 text-xs", c.state === "approved" || c.state === "own" ? "bg-status-readyBg text-status-ready" : "bg-status-actionBg text-status-action")}>
                            {c.name}: {c.withdrawn ? "Withdrawn" : CHILD_WORD[c.state]}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
                {selected.verdict.state === "check" && <p className="text-xs text-charcoal/70">Nobody is tagged in this photo, so you&apos;ll be asked to confirm who&apos;s in it before sending. Tagging it in Photos is better.</p>}
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn-ghost px-3 py-1.5" disabled={choosing} onClick={() => setSelected(null)}>
                    Back
                  </button>
                  <button type="button" className="btn-primary px-3 py-1.5" disabled={choosing || selected.verdict.state === "blocked"} onClick={() => void useIt(selected)} data-picker-use>
                    {choosing ? "Adding…" : selected.verdict.state === "blocked" ? "Can't use this photo" : "Use this photo"}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
        <div className="flex justify-end">
          <button type="button" className="btn-secondary" disabled={choosing} onClick={onClose} data-picker-cancel>
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  );
}
