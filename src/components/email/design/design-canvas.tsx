"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PhotoSettings, PhotoView } from "@/components/email/design/design-photo";
import { RichText, type RichTextHandle } from "@/components/email/design/rich-text";
import {
  ADDABLE,
  BANNER_TINTS,
  BLOCK_LABEL,
  BUILTIN_ART,
  EARLYDESK_LOGO_WIDTHS,
  BUTTON_COLOURS,
  COLOURS,
  FONTS,
  HEADING_SIZES,
  HOURS_LIMITS,
  LOGO_WIDTHS,
  SPACER_HEIGHTS,
  TEXT_SIZES,
  cloneBlock,
  isEarlydesk,
  isFirstVisit,
  WELCOME_PART_LABEL,
  WHEN_LABEL,
  newBlock,
  type Align,
  type Block,
  type BlockType,
  type Design,
  type DesignPhotoUse,
  type HoursRow,
  type Photo,
  type PhotoSlot,
  type TextStyle,
} from "@/lib/email-design/model";
import { firstVisitVisible } from "@/lib/email-design/first-visit";
import { fillDesign } from "@/lib/email-design/render";
import { WELCOME_INK, bannerTitleSize, hoursRow, percentOf, sectionHtml, visibleLength, welcomeRow, welcomeTitleSize } from "@/lib/email-design/render-earlydesk";
import { escapeHtml, richToText, safeHref, sanitizeRichHtml } from "@/lib/email-design/sanitize";

/** The handbook section's paragraphs are edited as plain text: blank lines
 * between paragraphs. */
const htmlToPlain = (html: string) => richToText(sanitizeRichHtml(html)).trim();
const plainToHtml = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => `<p>${escapeHtml(x).replace(/\n/g, "<br>")}</p>`)
    .join("");
import { cn } from "@/lib/utils";

const FIELDS = [
  { token: "parent_name", label: "Parent's first name" },
  { token: "child_name", label: "Child's first name" },
  { token: "turning_age", label: "Age turning (e.g. 4th)" },
  { token: "room_name", label: "Child's room" },
];

/** First visit invitation: its own fields (a missing child's name reads "your little one"). */
const VISIT_FIELDS = [
  { token: "visit_parent", label: "Parent's first name" },
  { token: "visit_child", label: "Child's first name" },
  { token: "visit_child_start", label: "Child's first name (starting a sentence)" },
];
const SAMPLE_HANDBOOK = "https://www.earlydesk.nz/handbook/beach-kids";

/** Built-in artwork in the editor (the email uses the full web address). */
const builtinSrc = (key: keyof typeof BUILTIN_ART) => `/email/${BUILTIN_ART[key].file}`;
const artSrc = (b: Extract<Block, { type: "banner" }>) => (b.art ? (b.art.builtin ? builtinSrc(b.art.builtin) : b.art.src) : null);

const fontStack = (key: string) => FONTS.find((f) => f.key === key)?.stack ?? FONTS[0].stack;
const CLASSIC_PAD = "px-5 sm:px-8";

export type PhotoSide = PhotoSlot;
const SLOT_LABEL: Record<PhotoSlot, string> = { main: "Large photo", left: "Left photo", right: "Right photo", top: "Top right", bottom: "Bottom right" };

type Props = {
  design: Design;
  logoSrc: string;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** record = add an undo step. */
  onChange: (next: Design, record: boolean) => void;
  /** Called when a text field gets focus (one undo step per edit). */
  onBeginTextEdit: () => void;
  uploading: Set<string>;
  onPickPhoto: (blockId: string, side: PhotoSide, file: File) => void;
  onCrop: (blockId: string, side: PhotoSide) => void;
  /** Upload banner artwork for this design (null = remove it). */
  onBannerArt: (blockId: string, file: File) => void;
  /** The child this email is about (one child's family), whose own photos
   * can be chosen. Null when the email isn't about one child. */
  photoChild: { id: string; name: string } | null;
  onChildPhoto: (blockId: string, side: PhotoSide) => void;
  /** "Choose from Photos" (stage 4). Null when this login has no Photos access. */
  onGalleryPhoto?: ((blockId: string, side: PhotoSide) => void) | null;
  /** The permission this email's photos are checked against. */
  photoUse?: DesignPhotoUse;
};

/** "Choose from Photos" for one photo spot, when this login has Photos. */
function galleryFor(p: { onGalleryPhoto?: ((blockId: string, side: PhotoSide) => void) | null }, blockId: string, side: PhotoSide): (() => void) | undefined {
  const fn = p.onGalleryPhoto;
  return fn ? () => fn(blockId, side) : undefined;
}

/** The email as it will look, with everything clickable. */
export function DesignCanvas(props: Props) {
  const { design, selectedId, onSelect, onChange } = props;
  const blocks = design.blocks;
  // First visit invitation: only the sections this family gets, with their
  // names in (a section shows its fields while it's being edited).
  const family = isFirstVisit(design) && Boolean(design.firstVisit);
  const shown = useMemo(() => firstVisitVisible(design), [design]);
  const filled = useMemo(() => (family ? new Map(fillDesign(design, "", "", {}).design.blocks.map((b) => [b.id, b])) : null), [design, family]);
  const set = (blocksNext: Block[], record = true) => onChange({ ...design, blocks: blocksNext }, record);
  const update = (id: string, patch: (b: Block) => Block, record = true) => set(blocks.map((b) => (b.id === id ? patch(b) : b)), record);

  const ed = isEarlydesk(design);
  const insertAt = (index: number, type: BlockType) => {
    const b = newBlock(type, design.theme);
    set([...blocks.slice(0, index), b, ...blocks.slice(index)]);
    onSelect(b.id);
  };
  const move = (id: string, dir: -1 | 1) => {
    const i = blocks.findIndex((b) => b.id === id);
    let j = i + dir;
    // Past any sections that aren't in this email, so a move is always seen.
    while (j >= 0 && j < blocks.length && !shown(blocks[j])) j += dir;
    if (i < 0 || j < 0 || j >= blocks.length) return;
    const next = [...blocks];
    if (Math.abs(j - i) === 1) [next[i], next[j]] = [next[j], next[i]];
    else next.splice(j, 0, next.splice(i, 1)[0]);
    set(next);
  };
  const duplicate = (id: string) => {
    const i = blocks.findIndex((b) => b.id === id);
    const copy = cloneBlock(blocks[i]);
    set([...blocks.slice(0, i + 1), copy, ...blocks.slice(i + 1)]);
    onSelect(copy.id);
  };
  const remove = (id: string) => {
    set(blocks.filter((b) => b.id !== id));
    onSelect(null);
  };

  const content = (
    <>
      <AddSection index={0} onAdd={insertAt} first quiet={family} />
      {blocks.map((b, i) => shown(b) && (
        <div key={b.id}>
          <BlockFrame
            {...props}
            filled={filled?.get(b.id) ?? null}
            block={b}
            index={i}
            count={blocks.length}
            selected={selectedId === b.id}
            onMove={(d) => move(b.id, d)}
            onDuplicate={() => duplicate(b.id)}
            onDelete={() => remove(b.id)}
            update={(patch, record) => update(b.id, patch, record)}
          />
          <AddSection index={i + 1} onAdd={insertAt} last={i === blocks.length - 1} quiet={family} />
        </div>
      ))}
    </>
  );
  if (ed) {
    // The Earlydesk look: a rounded white card on warm white, as families see it.
    return (
      <div className="mx-auto w-full max-w-[640px]" data-design-canvas data-theme="earlydesk" style={{ fontFamily: fontStack("dm_sans") }}>
        <div className="rounded-[22px] border border-[#e8e5eb] bg-white px-3 pb-4 pt-1 sm:px-[30px]">{content}</div>
        <p className="py-3 text-center text-[13px] text-[#625f6d]">
          Sent with{" "}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/email/earlydesk.png" alt="Earlydesk" width={89} className="inline-block align-middle" />
        </p>
      </div>
    );
  }
  return (
    <div className="mx-auto w-full max-w-[600px] bg-white shadow-card ring-1 ring-charcoal/10" data-design-canvas style={{ background: design.background }}>
      {content}
    </div>
  );
}

/** "+ Add section" between sections and at the bottom. */
function AddSection({ index, onAdd, first, last, quiet }: { index: number; onAdd: (index: number, type: BlockType) => void; first?: boolean; last?: boolean; /** Only shown when pointed at (a ready-made invitation). */ quiet?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={cn("group relative flex justify-center print:hidden", last ? "py-4" : "py-1", quiet && !first && !last && !open && "-my-3")} data-add-section={index}>
      {!last && <div className="pointer-events-none absolute inset-x-6 top-1/2 border-t border-dashed border-lilac-300 opacity-0 transition-opacity group-hover:opacity-100" />}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cn(
          "relative z-[1] rounded-full border bg-white px-3 py-1 text-xs font-medium transition-colors",
          last || open ? "border-lilac-300 text-lilac-700" : "border-charcoal/10 text-charcoal/50 hover:border-lilac-300 hover:text-lilac-700",
          first && !open && "opacity-70",
          quiet && !last && !open && "opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:pointer-events-none"
        )}
      >
        + Add section
      </button>
      {open && (
        <div role="menu" className="absolute top-full z-30 mt-1 grid w-[min(92vw,420px)] grid-cols-2 gap-1 rounded-xl border border-charcoal/10 bg-white p-2 shadow-cardHover">
          {ADDABLE.map((a) => (
            <button
              key={a.type}
              type="button"
              role="menuitem"
              className="flex flex-col items-start rounded-lg px-3 py-2 text-left hover:bg-lilac-50"
              onClick={() => {
                setOpen(false);
                onAdd(index, a.type);
              }}
              data-add-type={a.type}
            >
              <span className="text-sm font-medium text-charcoal">{a.label}</span>
              <span className="text-xs text-charcoal/60">{a.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type FrameProps = Props & {
  /** First visit invitation: this section as the family will see it. */
  filled?: Block | null;
  block: Block;
  index: number;
  count: number;
  selected: boolean;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  update: (patch: (b: Block) => Block, record?: boolean) => void;
};

function BlockFrame(p: FrameProps) {
  const { block, selected } = p;
  const rich = useRef<RichTextHandle>(null);
  const kickerRef = useRef<RichTextHandle>(null);
  const titleRef = useRef<RichTextHandle>(null);
  const [bannerField, setBannerField] = useState<"kicker" | "title">("title");
  const [side, setSide] = useState<"left" | "right">("left");
  const [slot, setSlot] = useState<"main" | "top" | "bottom">("main");
  // Sections of a family's invitation read as finished until they're clicked.
  const finished = p.filled && (block.type === "heading" || block.type === "text" || block.type === "button" || block.type === "handbook") ? p.filled : null;
  const isReply = block.type === "text" && /\{\{(personal_reply|visit_fees)\}\}/.test(block.html);
  const editing = selected && !isReply;
  const wasFinished = useRef(!selected);
  useEffect(() => {
    if (editing && finished && wasFinished.current && (block.type === "heading" || block.type === "text")) rich.current?.focus();
    wasFinished.current = !editing;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);
  const activeRich = block.type === "banner" ? (bannerField === "kicker" ? kickerRef : titleRef) : rich;
  return (
    <section
      className={cn("relative", selected ? "outline outline-2 outline-offset-0 outline-lilac-600" : "hover:outline hover:outline-1 hover:outline-lilac-300")}
      onClick={() => !selected && p.onSelect(block.id)}
      data-block={block.type}
      data-block-id={block.id}
      aria-label={`${BLOCK_LABEL[block.type]} section`}
    >
      {selected && <Toolbar {...p} rich={activeRich} side={side} setSide={setSide} />}
      {finished && !(editing && (block.type === "heading" || block.type === "text")) ? (
        <div
          tabIndex={0}
          role="button"
          aria-label={`Edit this ${BLOCK_LABEL[block.type].toLowerCase()}`}
          className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600"
          onClickCapture={(e) => (e.target as HTMLElement).closest("a") && e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.target === e.currentTarget) {
              e.preventDefault();
              p.onSelect(block.id);
            }
          }}
          data-finished
          // Our own renderer's HTML: the same function that makes the email.
          dangerouslySetInnerHTML={{ __html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${sectionHtml(p.design, finished, "/email")}</table>` }}
        />
      ) : (
        <BlockBody {...p} rich={rich} kickerRef={kickerRef} titleRef={titleRef} onBannerField={setBannerField} onPickSide={setSide} onPickSlot={setSlot} />
      )}
      {selected && isReply && finished && <p className="px-2 pb-2 text-xs text-charcoal/60">Change these words in the panel above.</p>}
      {editing && finished && block.type === "text" && /\{\{/.test(block.html) && <p className="px-2 pb-2 text-xs text-charcoal/60">Keep the {"{{…}}"} parts as they are: the names are filled in for you.</p>}
      {selected && block.type === "photo" && (
        <div className="border-t border-lilac-200 bg-lilac-50/60 p-3">
          <PhotoSettings
            photo={block.photo}
            label="photo"
            busy={p.uploading.has(`${block.id}:main`)}
            onPick={(f) => p.onPickPhoto(block.id, "main", f)}
            onCrop={() => p.onCrop(block.id, "main")}
            onChange={(photo) => p.update((b) => ({ ...(b as Extract<Block, { type: "photo" }>), photo }))}
            onGallery={galleryFor(p, block.id, "main")}
            use={p.photoUse}
          />
        </div>
      )}
      {selected && block.type === "photos2" && (
        <div className="border-t border-lilac-200 bg-lilac-50/60 p-3">
          <div className="mb-3 flex gap-1" role="tablist" aria-label="Which photo">
            {(["left", "right"] as const).map((s) => (
              <button key={s} type="button" role="tab" aria-selected={side === s} className={cn("rounded-full px-3 py-1 text-xs font-medium", side === s ? "bg-charcoal text-white" : "bg-white text-charcoal ring-1 ring-charcoal/15")} onClick={() => setSide(s)} data-photo-side={s}>
                {s === "left" ? "Left photo" : "Right photo"}
              </button>
            ))}
          </div>
          <PhotoSettings
            key={side}
            photo={block[side]}
            label={`${side} photo`}
            busy={p.uploading.has(`${block.id}:${side}`)}
            onPick={(f) => p.onPickPhoto(block.id, side, f)}
            onCrop={() => p.onCrop(block.id, side)}
            onChange={(photo) => p.update((b) => ({ ...(b as Extract<Block, { type: "photos2" }>), [side]: photo }))}
            onGallery={galleryFor(p, block.id, side)}
            use={p.photoUse}
          />
        </div>
      )}
      {selected && block.type === "photos3" && <TrioSettings {...p} block={block} slot={slot} setSlot={setSlot} />}
      {selected && block.type === "banner" && <BannerSettings {...p} block={block} />}
      {selected && block.type === "hours" && <HoursSettings {...p} block={block} />}
    </section>
  );
}

/** Three photos: which spot, where it comes from, and moving it around. */
function TrioSettings(p: FrameProps & { block: Extract<Block, { type: "photos3" }>; slot: "main" | "top" | "bottom"; setSlot: (s: "main" | "top" | "bottom") => void }) {
  const { block, slot } = p;
  const photo = block[slot];
  const slots = ["main", "top", "bottom"] as const;
  const swap = (to: "main" | "top" | "bottom") =>
    p.update((b) => {
      const t = b as Extract<Block, { type: "photos3" }>;
      return { ...t, [slot]: t[to], [to]: t[slot] };
    });
  return (
    <div className="border-t border-lilac-200 bg-lilac-50/60 p-3" data-trio-settings>
      <div className="mb-3 flex flex-wrap gap-1" role="tablist" aria-label="Which photo">
        {slots.map((s) => (
          <button key={s} type="button" role="tab" aria-selected={slot === s} className={cn("rounded-full px-3 py-1 text-xs font-medium", slot === s ? "bg-charcoal text-white" : "bg-white text-charcoal ring-1 ring-charcoal/15")} onClick={() => p.setSlot(s)} data-photo-slot={s}>
            {SLOT_LABEL[s]}
            {block[s].src ? "" : " (empty)"}
          </button>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        {p.photoChild && (
          <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => p.onChildPhoto(block.id, slot)} data-child-photos>
            Choose from {p.photoChild.name}&apos;s photos
          </button>
        )}
        {photo.src && (
          <>
            <button type="button" className="btn-ghost px-3 py-1.5 text-status-action" onClick={() => p.update((b) => ({ ...(b as Extract<Block, { type: "photos3" }>), [slot]: { ...photo, src: null, path: null, width: null, height: null, people: { status: "unknown" } } }))} data-remove-photo>
              Remove photo
            </button>
          </>
        )}
        <label className="flex items-center gap-1.5 text-xs text-charcoal/70">
          Swap with
          <select aria-label="Swap this photo with another spot" className="h-8 rounded-md border border-charcoal/15 bg-white px-1.5 text-xs" value="" onChange={(e) => e.target.value && swap(e.target.value as "main" | "top" | "bottom")} data-swap-photo>
            <option value="">…</option>
            {slots
              .filter((s) => s !== slot)
              .map((s) => (
                <option key={s} value={s}>
                  {SLOT_LABEL[s]}
                </option>
              ))}
          </select>
        </label>
      </div>
      <PhotoSettings
        key={slot}
        photo={photo}
        label={SLOT_LABEL[slot].toLowerCase()}
        busy={p.uploading.has(`${block.id}:${slot}`)}
        onPick={(f) => p.onPickPhoto(block.id, slot, f)}
        onCrop={() => p.onCrop(block.id, slot)}
        onChange={(next) => p.update((b) => ({ ...(b as Extract<Block, { type: "photos3" }>), [slot]: next }))}
        onGallery={p.photoChild ? undefined : galleryFor(p, block.id, slot)}
        use={p.photoUse}
        noCaption
        cropLabel="Reposition"
      />
      <p className="mt-2 text-xs text-charcoal/60">Photos are cropped to the same shape so the three line up. Empty spots are left out of the email, and with no photos the section isn&apos;t shown. On phones the large photo goes first.</p>
    </div>
  );
}

/** Opening hours: every date, time and label is a plain box to type in. */
function HoursSettings(p: FrameProps & { block: Extract<Block, { type: "hours" }> }) {
  const { block } = p;
  type H = Extract<Block, { type: "hours" }>;
  const set = (patch: Partial<H>, record = false) => p.update((b) => ({ ...(b as H), ...patch }), record);
  const setRow = (i: number, patch: Partial<HoursRow>, record = false) =>
    p.update((b) => {
      const h = b as H;
      return {
        ...h,
        rows: h.rows.map((r, j) => {
          if (j !== i) return r;
          const { closed, ...rest } = { ...r, ...patch };
          return closed ? { ...rest, closed: true as const } : rest;
        }),
      };
    }, record);
  const swap = (i: number, j: number) => {
    const rows = [...block.rows];
    [rows[i], rows[j]] = [rows[j], rows[i]];
    set({ rows }, true);
  };
  const box = "input min-h-[40px] py-1.5 text-sm";
  const small = "font-medium text-charcoal";
  return (
    <div className="flex flex-col gap-4 border-t border-lilac-200 bg-lilac-50/60 p-3 text-sm" data-hours-settings>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs">
          <span className={small}>Heading</span>
          <input className={box} maxLength={HOURS_LIMITS.title} value={block.title} onFocus={p.onBeginTextEdit} onChange={(e) => set({ title: e.target.value })} data-hours-title />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className={small}>Which year these dates are for</span>
          <input className={box} maxLength={HOURS_LIMITS.period} value={block.period} onFocus={p.onBeginTextEdit} onChange={(e) => set({ period: e.target.value })} placeholder="December 2026 and January 2027" data-hours-period />
          <span className="text-charcoal/60">A reminder for you. It isn&apos;t in the email.</span>
        </label>
      </div>
      <div className="flex flex-col gap-2">
        <div className="hidden gap-2 text-xs font-medium text-charcoal sm:grid sm:grid-cols-[1.25fr_1fr_3rem_6rem]" aria-hidden="true">
          <span>Dates</span>
          <span>Hours</span>
          <span>Closed</span>
          <span />
        </div>
        <ul className="flex flex-col gap-3 sm:gap-2">
          {block.rows.map((r, i) => (
            <li key={i} className="grid grid-cols-[1fr_auto] items-center gap-2 rounded-xl bg-white p-2 ring-1 ring-charcoal/10 sm:grid-cols-[1.25fr_1fr_3rem_6rem] sm:bg-transparent sm:p-0 sm:ring-0" data-hours-row={i}>
              <input className={cn(box, "col-span-2 sm:col-span-1")} maxLength={HOURS_LIMITS.when} aria-label={`Row ${i + 1} dates`} placeholder="Thu 24 – Mon 28 Dec" value={r.when} onFocus={p.onBeginTextEdit} onChange={(e) => setRow(i, { when: e.target.value })} data-hours-when />
              <input className={cn(box, "col-span-2 sm:col-span-1")} maxLength={HOURS_LIMITS.hours} aria-label={`Row ${i + 1} hours`} placeholder="8.30am – 2.30pm" value={r.hours} onFocus={p.onBeginTextEdit} onChange={(e) => setRow(i, { hours: e.target.value })} data-hours-hours />
              <label className="flex min-h-[40px] items-center gap-2 text-sm text-charcoal">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-charcoal"
                  checked={Boolean(r.closed)}
                  aria-label={`Row ${i + 1} closed`}
                  onChange={(e) => setRow(i, e.target.checked ? { closed: true, hours: "Closed" } : { closed: undefined, ...(r.hours.trim() === "Closed" ? { hours: "" } : {}) }, true)}
                  data-hours-closed
                />
                <span className="sm:hidden">Closed</span>
              </label>
              <span className="flex justify-end gap-0.5">
                <button type="button" className={toolBtn} disabled={i === 0} aria-label={`Move row ${i + 1} up`} title="Move up" onClick={() => swap(i, i - 1)}>
                  ↑
                </button>
                <button type="button" className={toolBtn} disabled={i === block.rows.length - 1} aria-label={`Move row ${i + 1} down`} title="Move down" onClick={() => swap(i, i + 1)}>
                  ↓
                </button>
                <button type="button" className={cn(toolBtn, "text-status-action")} aria-label={`Remove row ${i + 1}`} title="Remove row" onClick={() => set({ rows: block.rows.filter((_, j) => j !== i) }, true)} data-hours-remove>
                  ✕
                </button>
              </span>
            </li>
          ))}
        </ul>
        <button type="button" className="btn-secondary self-start px-3 py-1.5" disabled={block.rows.length >= HOURS_LIMITS.rows} onClick={() => set({ rows: [...block.rows, { when: "", hours: "" }] }, true)} data-hours-add>
          + Add row
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs">
          <span className={small}>Line under the hours</span>
          <input className={box} maxLength={HOURS_LIMITS.note} value={block.note} onFocus={p.onBeginTextEdit} onChange={(e) => set({ note: e.target.value })} data-hours-note />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className={small}>Its ending, in bold</span>
          <input className={box} maxLength={HOURS_LIMITS.note} value={block.noteBold} onFocus={p.onBeginTextEdit} onChange={(e) => set({ noteBold: e.target.value })} data-hours-note-bold />
        </label>
      </div>
      <p className="text-xs text-charcoal/60">Only the words in this email change. The calendar, bookings, absences and fees aren&apos;t touched. Remember the subject, preview text and pick-up line too.</p>
    </div>
  );
}

/** Banner artwork and background colour. */
function BannerSettings(p: FrameProps & { block: Extract<Block, { type: "banner" }> }) {
  const { block } = p;
  const input = useRef<HTMLInputElement>(null);
  const busy = p.uploading.has(`${block.id}:art`);
  const set = (patch: Partial<Extract<Block, { type: "banner" }>>) => p.update((b) => ({ ...(b as Extract<Block, { type: "banner" }>), ...patch }));
  return (
    <div className="flex flex-col gap-3 border-t border-lilac-200 bg-lilac-50/60 p-3 text-sm" data-banner-settings>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-charcoal">Artwork</span>
        {block.art?.builtin === "christmas" && (
          <button type="button" className="btn-secondary px-3 py-1.5 ring-2 ring-charcoal" data-art-christmas>
            {BUILTIN_ART.christmas.label}
          </button>
        )}
        {block.art?.builtin === "firstVisit" && (
          <button type="button" className="btn-secondary px-3 py-1.5 ring-2 ring-charcoal" data-art-first-visit>
            {BUILTIN_ART.firstVisit.label}
          </button>
        )}
        <button type="button" className={cn("btn-secondary px-3 py-1.5", block.art?.builtin === "birthday" && "ring-2 ring-charcoal")} onClick={() => set({ art: { builtin: "birthday" } })} data-art-birthday>
          Birthday balloons
        </button>
        <button type="button" className={cn("btn-secondary px-3 py-1.5", block.art?.builtin === "sunrise" && "ring-2 ring-charcoal")} onClick={() => set({ art: { builtin: "sunrise" } })} data-art-sunrise>
          {BUILTIN_ART.sunrise.label}
        </button>
        {/* Welcome-only artwork: offered where it's already in use, so other templates keep their own. */}
        {block.art?.builtin === "welcome" && (
          <button type="button" className="btn-secondary px-3 py-1.5 ring-2 ring-charcoal" data-art-welcome>
            {BUILTIN_ART.welcome.label}
          </button>
        )}
        <button type="button" className="btn-secondary px-3 py-1.5" disabled={busy} onClick={() => input.current?.click()} data-art-upload>
          {busy ? "Uploading…" : block.art && !block.art.builtin ? "Replace artwork" : "Upload artwork"}
        </button>
        <button type="button" className="btn-ghost px-3 py-1.5" disabled={!block.art} onClick={() => set({ art: null })} data-art-remove>
          Remove artwork
        </button>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          aria-label="Upload banner artwork"
          data-art-input
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) p.onBannerArt(block.id, f);
          }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Banner background colour">
        <span className="mr-1 text-xs text-charcoal/60">Background colour</span>
        {BANNER_TINTS.map((t) => (
          <button key={t.value} type="button" title={t.label} aria-label={t.label} aria-pressed={block.tint === t.value} onClick={() => set({ tint: t.value })} className={cn("h-6 w-6 rounded-full ring-1 ring-charcoal/20", block.tint === t.value && "ring-2 ring-charcoal")} style={{ background: t.value }} data-banner-tint={t.label} />
        ))}
      </div>
      <p className="text-xs text-charcoal/60">Use artwork with no words in it, with the right-hand side decorated and the left side plain: about 1100 × 320 pixels. The words are typed on top, so they can be changed here and stay readable if an email app hides pictures (the background colour shows instead). Artwork belongs to this design only.</p>
    </div>
  );
}

function BlockBody(
  p: FrameProps & {
    rich: React.RefObject<RichTextHandle>;
    kickerRef: React.RefObject<RichTextHandle>;
    titleRef: React.RefObject<RichTextHandle>;
    onBannerField: (f: "kicker" | "title") => void;
    onPickSide: (s: "left" | "right") => void;
    onPickSlot: (s: "main" | "top" | "bottom") => void;
  }
) {
  const { block } = p;
  const ed = isEarlydesk(p.design);
  const PAD = ed ? "px-0" : CLASSIC_PAD;
  switch (block.type) {
    case "logo":
      return (
        <div className={cn(PAD, ed ? "pb-1 pt-4" : "pb-3 pt-6")} style={{ textAlign: block.align }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={ed ? "/email/beach-kids.png" : p.logoSrc} alt="Beach Kids Waihi" style={{ width: block.width, maxWidth: "100%", display: "inline-block" }} />
        </div>
      );
    case "banner": {
      const src = artSrc(block);
      // Sized on the words as typed here (a {{field}} is longer than most
      // names); Preview shows the real size for a family.
      const size = bannerTitleSize(visibleLength(block.title));
      const xmas = block.art?.builtin === "christmas";
      // Both keep the picture's own shape, with the words on its clear left side.
      const sandpit = block.art?.builtin === "firstVisit" || xmas;
      const focus = (f: "kicker" | "title") => () => {
        p.onSelect(block.id);
        p.onBannerField(f);
        p.onBeginTextEdit();
      };
      return (
        <div className={cn(ed ? "py-2.5" : `${CLASSIC_PAD} py-2.5`)}>
          <div
            className={cn("flex items-center overflow-hidden rounded-2xl", sandpit ? "aspect-[3/1]" : "min-h-[120px] sm:min-h-[160px]")}
            style={{ backgroundColor: block.tint, backgroundImage: src ? `url("${src}")` : undefined, backgroundSize: "cover", backgroundPosition: xmas ? "center" : sandpit ? "50% 54%" : "right center", backgroundRepeat: "no-repeat" }}
            data-banner-art={src ?? "none"}
          >
            <div className={cn("flex flex-col", sandpit ? "pl-3 sm:pl-[26px]" : "gap-1 py-5 pl-4 sm:py-6 sm:pl-7", xmas ? "w-[53%]" : sandpit ? "w-[48%]" : src ? "w-[62%] sm:w-[58%]" : "w-full pr-4 sm:pr-7")}>
              {(!sandpit || p.selected || block.kicker) && <RichText
                ref={p.kickerRef}
                html={block.kicker}
                inline
                label="Banner line above the title"
                className="font-bold [&:empty]:before:text-charcoal/40 [&:empty]:before:content-['Line_above_(optional)']"
                style={block.art?.builtin === "sunrise"
                  ? { fontFamily: fontStack("dm_sans"), fontSize: 12, lineHeight: 1.4, color: "#163f49", letterSpacing: "1px", textTransform: "uppercase" }
                  : { fontFamily: fontStack("dm_sans"), fontSize: 19, lineHeight: 1.3, color: block.art?.builtin === "welcome" || sandpit ? WELCOME_INK : "#62527e", ...(sandpit ? { fontSize: 13 } : {}) }}
                onFocus={focus("kicker")}
                onChange={(html) => p.update((b) => ({ ...(b as Extract<Block, { type: "banner" }>), kicker: html }), false)}
              />}
              <RichText
                ref={p.titleRef}
                html={block.title}
                inline
                label="Banner title"
                className={cn("font-bold [overflow-wrap:anywhere]", xmas && "first-line:text-[length:clamp(17px,4.9vw,31px)] first-line:text-charcoal")}
                style={{ fontFamily: fontStack("dm_sans"), fontSize: xmas ? "clamp(12px, 3.5vw, 22px)" : sandpit ? "clamp(18px, 5.4vw, 35px)" : block.art?.builtin === "welcome" ? welcomeTitleSize(visibleLength(block.title)).desktop : Math.round(size.desktop * 0.85), lineHeight: 1.1, letterSpacing: "-1px", color: block.art?.builtin === "welcome" || sandpit ? WELCOME_INK : "#292735" }}
                onFocus={focus("title")}
                onChange={(html) => p.update((b) => ({ ...(b as Extract<Block, { type: "banner" }>), title: html }), false)}
              />
            </div>
          </div>
        </div>
      );
    }
    case "photos3":
      return (
        <div className={cn("flex flex-col gap-2 py-3 sm:flex-row", !ed && CLASSIC_PAD)} data-trio>
          {(["main", "top", "bottom"] as const).every((s) => !block[s].src) && <span className="sr-only">No photos yet: this section isn&apos;t shown in the email until one is added.</span>}
          <div className="w-full overflow-hidden rounded-xl sm:w-[66%] sm:self-stretch" onClick={() => p.onPickSlot("main")} data-trio-slot="main">
            <TrioPhoto {...p} slot="main" />
          </div>
          <div className="flex w-full flex-row gap-2 sm:w-[34%] sm:flex-col">
            {(["top", "bottom"] as const).map((s) => (
              <div key={s} className="w-1/2 overflow-hidden rounded-xl sm:w-full" onClick={() => p.onPickSlot(s)} data-trio-slot={s}>
                <TrioPhoto {...p} slot={s} />
              </div>
            ))}
          </div>
        </div>
      );
    case "heading":
    case "text": {
      const s = block.style;
      const panel = block.type === "text" ? block.panel ?? null : null;
      const panelClass = panel ? { sea: "bg-[#eaf5f3]", apricot: "bg-[#fdf0dc]", allergy: "border-l-4 border-[#e8825a] bg-[#fdeee3]", soft: "bg-[#f5f3ee]", pin: "bg-[#e3f1e8]", visit: "bg-[#ebf5f0]" }[panel] : "";
      const cond = "when" in block && block.when && !p.filled ? WHEN_LABEL[block.when] : null;
      const kept = block.type === "text" && block.keep && !p.filled;
      return (
        <div className={panel ? cn("mb-4 mt-0.5 rounded-xl px-[18px] pb-0.5 pt-3.5", panelClass) : cn(PAD, block.type === "heading" ? (ed ? "pb-1.5 pt-5" : "pb-2.5 pt-5") : "py-1.5")}>
          {(cond || kept || panel === "pin") && (
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-charcoal/60" contentEditable={false} data-block-when={"when" in block ? block.when ?? "" : ""}>
              {[cond, kept && !("when" in block && block.when?.startsWith("fv_")) ? "Always included" : null, panel === "pin" ? "The code is typed in when a family's email is approved, never here" : null].filter(Boolean).join(" · ")}
            </p>
          )}
          <RichText
            ref={p.rich}
            html={block.html}
            inline={block.type === "heading"}
            label={block.type === "heading" ? "Heading text" : "Paragraph text"}
            className={block.type === "heading" ? "font-bold" : cn(ed ? "[&_a]:font-bold [&_a]:text-[#62527e]" : "[&_a]:text-[#0b4f6c]", "[&_a]:underline [&_li]:mb-1.5 [&_ol]:mb-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:mb-3 [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-6")}
            style={{ fontFamily: fontStack(s.font), fontSize: s.size, color: s.color, textAlign: s.align, lineHeight: block.type === "heading" ? (ed ? 1.35 : 1.2) : ed ? 1.5 : 1.6 }}
            onFocus={() => {
              p.onSelect(block.id);
              p.onBeginTextEdit();
            }}
            onChange={(html) => p.update((b) => ({ ...(b as Extract<Block, { type: "heading" | "text" }>), html }), false)}
          />
        </div>
      );
    }
    case "photo":
      return (
        <div className="py-2.5">
          <PhotoView photo={block.photo} label="photo" busy={p.uploading.has(`${block.id}:main`)} onPick={(f) => p.onPickPhoto(block.id, "main", f)} onGallery={galleryFor(p, block.id, "main")} />
        </div>
      );
    case "photos2":
      return (
        <div className="flex flex-col py-2.5 sm:flex-row">
          {(["left", "right"] as const).map((s) => (
            <div key={s} className="w-full sm:w-1/2" onClick={() => p.onPickSide(s)} data-photo-half={s}>
              <PhotoView photo={block[s]} label={`${s} photo`} busy={p.uploading.has(`${block.id}:${s}`)} onPick={(f) => p.onPickPhoto(block.id, s, f)} ratio={0.75} onGallery={galleryFor(p, block.id, s)} />
            </div>
          ))}
        </div>
      );
    case "button":
      if (block.wide)
        return (
          <div className={PAD} data-visit-button>
            <div dangerouslySetInnerHTML={{ __html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${sectionHtml(p.design, block, "/email")}</table>` }} />
            <p className="-mt-2 pb-2 text-xs text-charcoal/60">Opens the centre&apos;s saved enrolment form. {block.when ? WHEN_LABEL[block.when] : ""}</p>
          </div>
        );
      return (
        <div className={cn(PAD, "py-3")} style={{ textAlign: block.align }}>
          <span className="inline-block rounded-md px-6 py-3 font-bold text-white" style={{ background: block.color, fontFamily: fontStack("arial"), fontSize: 16 }}>
            {block.label || "Button"}
          </span>
          {!safeHref(block.url) && <span className="mt-1 block text-xs text-status-action">Add the web address in the section settings.</span>}
        </div>
      );
    case "divider":
      return (
        <div className={cn(PAD, "py-3.5")}>
          <div style={{ borderTop: `1px solid ${block.color}` }} />
        </div>
      );
    case "spacer":
      return <div style={{ height: block.height }} className="bg-[repeating-linear-gradient(45deg,transparent,transparent_6px,rgba(41,39,53,0.03)_6px,rgba(41,39,53,0.03)_12px)]" />;
    case "progress": {
      const pct = percentOf(block.percent);
      return (
        <div className={cn(PAD, "py-3")} data-progress-block>
          <div className="rounded-2xl bg-[#F3F0F8] px-6 py-5" style={{ fontFamily: fontStack("dm_sans") }}>
            {(block.rows ?? []).map((r, i) => (
              <div key={i} className={cn("flex flex-wrap justify-between gap-x-3 text-base", i > 0 && "mt-3")}>
                <span className="text-[#625F6D]">{r.label}</span>
                <span className="font-bold text-charcoal">{r.value}</span>
              </div>
            ))}
            {!(block.rows ?? []).length && (
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
              <span className="text-[18px] font-bold text-charcoal">{block.title}</span>
              <span className="text-[17px] font-bold text-[#62527e]">{block.value}</span>
            </div>
            )}
            {!(block.rows ?? []).length && (pct !== null || /\{\{/.test(block.percent)) && (
              <div className="mt-3.5 h-2 overflow-hidden rounded-md bg-[#E3DDEC]">
                <div className="h-2 rounded-md bg-[#8B78B5]" style={{ width: `${pct ?? 70}%` }} />
              </div>
            )}
            {block.note && <p className="mt-3 text-sm text-[#625F6D]">{block.note}</p>}
          </div>
          <p className="mt-1.5 text-xs text-charcoal/60">Filled in from each teacher&apos;s pay parity records when it&apos;s previewed or sent. The {"{{fields}}"} can&apos;t be typed over here.</p>
        </div>
      );
    }
    case "handbook":
      if (block.look === "link")
        return (
          <div className={PAD} data-handbook-block onClickCapture={(e) => (e.target as HTMLElement).closest("a") && e.preventDefault()}>
            <div dangerouslySetInnerHTML={{ __html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${sectionHtml(p.design, { ...block, url: SAMPLE_HANDBOOK }, "/email")}</table>` }} />
            <p className="pb-2 text-xs text-charcoal/60">Shown while the handbook is published, linking to its latest version. Otherwise the whole section is left out.</p>
          </div>
        );
      return (
        <div className={cn(PAD, "py-3")} data-handbook-block>
          <div className="rounded-2xl border border-[#e4dcf1] bg-[#f3effa] px-5 py-4" style={{ fontFamily: fontStack("dm_sans") }}>
            {block.title.trim() && <p className="mb-1.5 text-[18px] font-bold text-charcoal">{block.title}</p>}
            {htmlToPlain(block.html) && <p className="mb-3 whitespace-pre-line text-[15.5px] leading-[23px] text-charcoal">{htmlToPlain(block.html)}</p>}
            <span className="inline-block rounded-full bg-[#62527e] px-6 py-3 text-base font-bold text-white">{block.label || "Read our whānau handbook"} →</span>
          </div>
          <p className="mt-1.5 text-xs text-charcoal/60">
            Shown while the handbook is published, linking to its latest version. The address is added for you. Until it&apos;s published, families see this instead:
          </p>
          <p className="mt-1 whitespace-pre-line rounded-lg border border-dashed border-charcoal/20 px-3 py-2 text-sm text-charcoal/80" data-handbook-fallback>
            {htmlToPlain(block.fallback) || "Nothing (the section is left out)."}
          </p>
        </div>
      );
    case "hours":
      return (
        <div className={PAD} data-hours-block>
          {/* Our own renderer's HTML (escaped text, no user markup). */}
          <div dangerouslySetInnerHTML={{ __html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${hoursRow(block)}</table>` }} />
          <p className="-mt-2.5 pb-3 text-xs text-charcoal/60" data-hours-period-note>
            {block.period.trim() ? `Dates for ${block.period.trim()}. ` : ""}Click the panel to change dates and times. This line isn&apos;t in the email.
          </p>
        </div>
      );
    case "welcome":
      return (
        <div className={cn(PAD, "py-3")} data-welcome-block={block.part}>
          {/* Our own renderer's HTML (escaped text, no user markup). */}
          <div dangerouslySetInnerHTML={{ __html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${welcomeRow(block)}</table>` }} />
          <p className="mt-1.5 text-xs text-charcoal/60">
            {WELCOME_PART_LABEL[block.part]}: {block.fill ? "filled in for this family." : "sample children shown here. Each family's own details are filled in when you prepare their welcome email."}
          </p>
        </div>
      );
  }
}

/** One spot in "Three photos": the photo, or ways to add one. */
function TrioPhoto(p: FrameProps & { slot: "main" | "top" | "bottom" }) {
  const b = p.block as Extract<Block, { type: "photos3" }>;
  const photo = b[p.slot];
  const busy = p.uploading.has(`${b.id}:${p.slot}`);
  const main = p.slot === "main";
  if (photo.src)
    return (
      <figure className={cn("relative m-0", main && "sm:h-full")}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo.src} alt={photo.alt || SLOT_LABEL[p.slot]} className={cn("block aspect-[3/4] w-full object-cover", main && "sm:aspect-auto sm:h-full")} />
        {busy && <div className="absolute inset-0 flex items-center justify-center bg-white/70 text-sm font-medium text-charcoal">Uploading…</div>}
      </figure>
    );
  return (
    <div className="relative">
      <PhotoView photo={photo} label={SLOT_LABEL[p.slot].toLowerCase()} busy={busy} onPick={(f) => p.onPickPhoto(b.id, p.slot, f)} ratio={4 / 3} onGallery={p.photoChild ? undefined : galleryFor(p, b.id, p.slot)} />
      {p.photoChild && (
        <button
          type="button"
          className="absolute inset-x-2 bottom-2 rounded-lg bg-white/90 px-2 py-1 text-xs font-medium text-lilac-700 ring-1 ring-lilac-200 hover:bg-white"
          onClick={(e) => {
            e.stopPropagation();
            p.onChildPhoto(b.id, p.slot);
          }}
          data-child-photos-slot={p.slot}
        >
          {p.photoChild.name}&apos;s photos
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Section toolbar
// ---------------------------------------------------------------------------

const toolBtn = "inline-flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-sm text-charcoal hover:bg-charcoal/5 disabled:opacity-30";
const keep = (e: React.MouseEvent) => e.preventDefault(); // keep the text selection

function Toolbar(p: FrameProps & { rich: React.RefObject<RichTextHandle>; side: "left" | "right"; setSide: (s: "left" | "right") => void }) {
  const { block } = p;
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState("https://");
  const isText = block.type === "heading" || block.type === "text";
  const fields = isFirstVisit(p.design) ? VISIT_FIELDS : FIELDS;
  const setStyle = (patch: Partial<TextStyle>) =>
    p.update((b) => ({ ...(b as Extract<Block, { type: "heading" | "text" }>), style: { ...(b as Extract<Block, { type: "heading" | "text" }>).style, ...patch } }));
  const align = (a: Align) => (isText ? setStyle({ align: a }) : p.update((b) => ({ ...(b as any), align: a })));
  const currentAlign: Align | null = isText ? block.style.align : block.type === "logo" || block.type === "button" ? block.align : null;

  return (
    <div className="sticky top-0 z-20 flex flex-col gap-1 border-b sm:top-[3.75rem] border-lilac-200 bg-white/95 px-2 py-1.5 shadow-sm backdrop-blur print:hidden" onClick={(e) => e.stopPropagation()} data-block-toolbar>
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-1 rounded bg-lilac-100 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-lilac-700">{BLOCK_LABEL[block.type]}</span>
        {isText && (
          <>
            <select aria-label="Font" className="h-8 rounded-md border border-charcoal/15 bg-white px-1.5 text-xs" value={block.style.font} onChange={(e) => setStyle({ font: e.target.value as TextStyle["font"] })}>
              {FONTS.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
            <select aria-label="Size" className="h-8 rounded-md border border-charcoal/15 bg-white px-1.5 text-xs" value={block.style.size} onChange={(e) => setStyle({ size: Number(e.target.value) })}>
              {(block.type === "heading" ? HEADING_SIZES : TEXT_SIZES).map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
            <button type="button" className={cn(toolBtn, "font-bold")} onMouseDown={keep} onClick={() => p.rich.current?.exec("bold")} aria-label="Bold" title="Bold">
              B
            </button>
            <button type="button" className={cn(toolBtn, "italic")} onMouseDown={keep} onClick={() => p.rich.current?.exec("italic")} aria-label="Italic" title="Italic">
              I
            </button>
            <button type="button" className={cn(toolBtn, "underline")} onMouseDown={keep} onClick={() => p.rich.current?.exec("underline")} aria-label="Underline" title="Underline">
              U
            </button>
            {block.type === "text" && (
              <>
                <button type="button" className={toolBtn} onMouseDown={keep} onClick={() => p.rich.current?.exec("insertUnorderedList")} aria-label="Bullet points" title="Bullet points">
                  • List
                </button>
                <button type="button" className={toolBtn} onMouseDown={keep} onClick={() => p.rich.current?.exec("insertOrderedList")} aria-label="Numbered list" title="Numbered list">
                  1. List
                </button>
              </>
            )}
            <button
              type="button"
              className={toolBtn}
              onMouseDown={keep}
              onClick={() => {
                p.rich.current?.saveSelection();
                setLinkOpen((o) => !o);
              }}
              aria-label="Link"
              title="Link"
            >
              🔗 Link
            </button>
            <select
              aria-label="Insert a personalisation field"
              className="h-8 rounded-md border border-charcoal/15 bg-white px-1.5 text-xs"
              value=""
              onMouseDown={() => p.rich.current?.saveSelection()}
              onChange={(e) => {
                if (e.target.value) p.rich.current?.insertText(`{{${e.target.value}}}`);
              }}
            >
              <option value="">+ Field</option>
              {fields.map((f) => (
                <option key={f.token} value={f.token}>
                  {f.label}
                </option>
              ))}
            </select>
          </>
        )}
        {currentAlign && (
          <span className="flex" role="group" aria-label="Alignment">
            {(["left", "center", "right"] as Align[]).map((a) => (
              <button key={a} type="button" className={cn(toolBtn, currentAlign === a && "bg-charcoal/10")} onClick={() => align(a)} aria-label={`Align ${a}`} aria-pressed={currentAlign === a} title={`Align ${a}`}>
                {a === "left" ? "⇤" : a === "center" ? "↔" : "⇥"}
              </button>
            ))}
          </span>
        )}
        {block.type === "banner" && (
          <select
            aria-label="Insert a personalisation field in the banner"
            className="h-8 rounded-md border border-charcoal/15 bg-white px-1.5 text-xs"
            value=""
            onMouseDown={() => p.rich.current?.saveSelection()}
            onChange={(e) => {
              if (e.target.value) p.rich.current?.insertText(`{{${e.target.value}}}`);
            }}
            data-banner-field
          >
            <option value="">+ Field</option>
            {fields.map((f) => (
              <option key={f.token} value={f.token}>
                {f.label}
              </option>
            ))}
          </select>
        )}
        {block.type === "logo" && (
          <select aria-label="Logo size" className="h-8 rounded-md border border-charcoal/15 bg-white px-1.5 text-xs" value={block.width} onChange={(e) => p.update((b) => ({ ...(b as any), width: Number(e.target.value) }))}>
            {(isEarlydesk(p.design) ? EARLYDESK_LOGO_WIDTHS : LOGO_WIDTHS).map((w) => (
              <option key={w.value} value={w.value}>
                {w.label}
              </option>
            ))}
          </select>
        )}
        {block.type === "spacer" && (
          <select aria-label="Space" className="h-8 rounded-md border border-charcoal/15 bg-white px-1.5 text-xs" value={block.height} onChange={(e) => p.update((b) => ({ ...(b as any), height: Number(e.target.value) }))}>
            {SPACER_HEIGHTS.map((h) => (
              <option key={h.value} value={h.value}>
                {h.label}
              </option>
            ))}
          </select>
        )}
        <span className="ml-auto flex items-center gap-0.5">
          <button type="button" className={toolBtn} disabled={p.index === 0} onClick={() => p.onMove(-1)} aria-label="Move up" title="Move up" data-move-up>
            ↑
          </button>
          <button type="button" className={toolBtn} disabled={p.index === p.count - 1} onClick={() => p.onMove(1)} aria-label="Move down" title="Move down" data-move-down>
            ↓
          </button>
          <button type="button" className={toolBtn} onClick={p.onDuplicate} aria-label="Duplicate" title="Duplicate" data-duplicate>
            ⧉
          </button>
          <button type="button" className={cn(toolBtn, "text-status-action")} onClick={p.onDelete} aria-label="Delete section" title="Delete" data-delete>
            🗑
          </button>
        </span>
      </div>
      {(isText || block.type === "divider" || block.type === "button") && (
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={isText ? "Text colour" : "Colour"}>
          <span className="mr-1 text-[11px] text-charcoal/60">{isText ? "Colour (selected words, or the whole section)" : "Colour"}</span>
          {(block.type === "button" ? BUTTON_COLOURS : block.type === "divider" ? [{ value: "#dddddd", label: "Light grey" }, ...COLOURS] : COLOURS).map((c) => (
            <button
              key={c.value}
              type="button"
              title={c.label}
              aria-label={c.label}
              onMouseDown={keep}
              onClick={() => {
                if (isText && p.rich.current?.hasSelection()) p.rich.current.exec("foreColor", c.value);
                else if (isText) setStyle({ color: c.value });
                else p.update((b) => ({ ...(b as any), color: c.value }));
              }}
              className="h-6 w-6 rounded-full ring-1 ring-charcoal/20 hover:ring-2 hover:ring-charcoal/50"
              style={{ background: c.value }}
            />
          ))}
        </div>
      )}
      {block.type === "button" && (
        <div className="grid gap-2 py-1 sm:grid-cols-2">
          <label className="flex flex-col gap-0.5 text-xs">
            <span className="font-medium text-charcoal">Button words</span>
            <input className="input py-1.5 text-sm" maxLength={80} value={block.label} onFocus={p.onBeginTextEdit} onChange={(e) => p.update((b) => ({ ...(b as any), label: e.target.value }), false)} />
          </label>
          {/^\{\{\w+\}\}$/.test(block.url) ? <p className="self-end pb-2 text-xs text-charcoal/60">Opens the centre&apos;s saved enrolment form.</p> : <label className="flex flex-col gap-0.5 text-xs">
            <span className="font-medium text-charcoal">Opens this web page</span>
            <input className="input py-1.5 text-sm" maxLength={500} inputMode="url" value={block.url} onFocus={p.onBeginTextEdit} onChange={(e) => p.update((b) => ({ ...(b as any), url: e.target.value.trim() }), false)} placeholder="https://" />
          </label>}
        </div>
      )}
      {block.type === "handbook" && (
        <div className="grid gap-2 py-1 sm:grid-cols-2" data-handbook-settings>
          <label className="flex flex-col gap-0.5 text-xs">
            <span className="font-medium text-charcoal">Title</span>
            <input className="input py-1.5 text-sm" maxLength={120} value={block.title} onFocus={p.onBeginTextEdit} onChange={(e) => p.update((b) => ({ ...(b as any), title: e.target.value }), false)} data-handbook-title />
          </label>
          <label className="flex flex-col gap-0.5 text-xs">
            <span className="font-medium text-charcoal">{block.look === "link" ? "Link words" : "Button words"}</span>
            <input className="input py-1.5 text-sm" maxLength={80} value={block.label} onFocus={p.onBeginTextEdit} onChange={(e) => p.update((b) => ({ ...(b as any), label: e.target.value }), false)} data-handbook-label />
          </label>
          <label className="flex flex-col gap-0.5 text-xs sm:col-span-2">
            <span className="font-medium text-charcoal">{block.look === "link" ? "Words above the link" : "Words above the button"}</span>
            <textarea className="input min-h-[4.5rem] py-1.5 text-sm" maxLength={1500} defaultValue={htmlToPlain(block.html)} onFocus={p.onBeginTextEdit} onChange={(e) => p.update((b) => ({ ...(b as any), html: plainToHtml(e.target.value) }), false)} data-handbook-text />
          </label>
          {block.look !== "link" && <label className="flex flex-col gap-0.5 text-xs sm:col-span-2">
            <span className="font-medium text-charcoal">While no handbook is published, show instead</span>
            <textarea className="input min-h-[4.5rem] py-1.5 text-sm" maxLength={1500} defaultValue={htmlToPlain(block.fallback)} onFocus={p.onBeginTextEdit} onChange={(e) => p.update((b) => ({ ...(b as any), fallback: plainToHtml(e.target.value) }), false)} data-handbook-fallback-input placeholder="Leave empty to leave the section out" />
          </label>}
        </div>
      )}
      {linkOpen && isText && (
        <div className="flex flex-wrap items-center gap-2 py-1">
          <input className="input w-auto flex-1 py-1.5 text-sm" value={href} onChange={(e) => setHref(e.target.value)} aria-label="Link address" placeholder="https://" />
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-sm"
            onMouseDown={keep}
            onClick={() => {
              const ok = safeHref(href);
              if (!ok) return;
              p.rich.current?.link(ok);
              setLinkOpen(false);
            }}
            disabled={!safeHref(href)}
          >
            Add link
          </button>
          <button
            type="button"
            className="btn-ghost px-3 py-1.5 text-sm"
            onMouseDown={keep}
            onClick={() => {
              p.rich.current?.link(null);
              setLinkOpen(false);
            }}
          >
            Remove link
          </button>
          <span className="w-full text-[11px] text-charcoal/60">Select the words first, then add the address (https://, mailto: or tel:).</span>
        </div>
      )}
    </div>
  );
}

export type { Photo };
