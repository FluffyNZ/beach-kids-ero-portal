"use client";

import { useRef, useState } from "react";
import { PhotoSettings, PhotoView } from "@/components/email/design/design-photo";
import { RichText, type RichTextHandle } from "@/components/email/design/rich-text";
import {
  ADDABLE,
  BLOCK_LABEL,
  BUTTON_COLOURS,
  COLOURS,
  FONTS,
  HEADING_SIZES,
  LOGO_WIDTHS,
  SPACER_HEIGHTS,
  TEXT_SIZES,
  cloneBlock,
  newBlock,
  type Align,
  type Block,
  type BlockType,
  type Design,
  type Photo,
  type TextStyle,
} from "@/lib/email-design/model";
import { safeHref } from "@/lib/email-design/sanitize";
import { cn } from "@/lib/utils";

const FIELDS = [
  { token: "parent_name", label: "Parent's first name" },
  { token: "child_name", label: "Child's first name" },
  { token: "room_name", label: "Child's room" },
];

const fontStack = (key: string) => FONTS.find((f) => f.key === key)?.stack ?? FONTS[0].stack;
const PAD = "px-5 sm:px-8";

export type PhotoSide = "main" | "left" | "right";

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
};

/** The email as it will look, with everything clickable. */
export function DesignCanvas(props: Props) {
  const { design, selectedId, onSelect, onChange } = props;
  const blocks = design.blocks;
  const set = (blocksNext: Block[], record = true) => onChange({ ...design, blocks: blocksNext }, record);
  const update = (id: string, patch: (b: Block) => Block, record = true) => set(blocks.map((b) => (b.id === id ? patch(b) : b)), record);

  const insertAt = (index: number, type: BlockType) => {
    const b = newBlock(type);
    set([...blocks.slice(0, index), b, ...blocks.slice(index)]);
    onSelect(b.id);
  };
  const move = (id: string, dir: -1 | 1) => {
    const i = blocks.findIndex((b) => b.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= blocks.length) return;
    const next = [...blocks];
    [next[i], next[j]] = [next[j], next[i]];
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

  return (
    <div className="mx-auto w-full max-w-[600px] bg-white shadow-card ring-1 ring-charcoal/10" data-design-canvas style={{ background: design.background }}>
      <AddSection index={0} onAdd={insertAt} first />
      {blocks.map((b, i) => (
        <div key={b.id}>
          <BlockFrame
            {...props}
            block={b}
            index={i}
            count={blocks.length}
            selected={selectedId === b.id}
            onMove={(d) => move(b.id, d)}
            onDuplicate={() => duplicate(b.id)}
            onDelete={() => remove(b.id)}
            update={(patch, record) => update(b.id, patch, record)}
          />
          <AddSection index={i + 1} onAdd={insertAt} last={i === blocks.length - 1} />
        </div>
      ))}
    </div>
  );
}

/** "+ Add section" between sections and at the bottom. */
function AddSection({ index, onAdd, first, last }: { index: number; onAdd: (index: number, type: BlockType) => void; first?: boolean; last?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={cn("group relative flex justify-center print:hidden", last ? "py-4" : "py-1")} data-add-section={index}>
      {!last && <div className="pointer-events-none absolute inset-x-6 top-1/2 border-t border-dashed border-lilac-300 opacity-0 transition-opacity group-hover:opacity-100" />}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cn(
          "relative z-[1] rounded-full border bg-white px-3 py-1 text-xs font-medium transition-colors",
          last || open ? "border-lilac-300 text-lilac-700" : "border-charcoal/10 text-charcoal/50 hover:border-lilac-300 hover:text-lilac-700",
          first && !open && "opacity-70"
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
  const [side, setSide] = useState<"left" | "right">("left");
  return (
    <section
      className={cn("relative", selected ? "outline outline-2 outline-offset-0 outline-lilac-600" : "hover:outline hover:outline-1 hover:outline-lilac-300")}
      onClick={() => !selected && p.onSelect(block.id)}
      data-block={block.type}
      data-block-id={block.id}
      aria-label={`${BLOCK_LABEL[block.type]} section`}
    >
      {selected && <Toolbar {...p} rich={rich} side={side} setSide={setSide} />}
      <BlockBody {...p} rich={rich} onPickSide={setSide} />
      {selected && block.type === "photo" && (
        <div className="border-t border-lilac-200 bg-lilac-50/60 p-3">
          <PhotoSettings
            photo={block.photo}
            label="photo"
            busy={p.uploading.has(`${block.id}:main`)}
            onPick={(f) => p.onPickPhoto(block.id, "main", f)}
            onCrop={() => p.onCrop(block.id, "main")}
            onChange={(photo) => p.update((b) => ({ ...(b as Extract<Block, { type: "photo" }>), photo }))}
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
          />
        </div>
      )}
    </section>
  );
}

function BlockBody(p: FrameProps & { rich: React.RefObject<RichTextHandle>; onPickSide: (s: "left" | "right") => void }) {
  const { block } = p;
  switch (block.type) {
    case "logo":
      return (
        <div className={cn(PAD, "pb-3 pt-6")} style={{ textAlign: block.align }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.logoSrc} alt="Beach Kids Waihi" style={{ width: block.width, maxWidth: "100%", display: "inline-block" }} />
        </div>
      );
    case "heading":
    case "text": {
      const s = block.style;
      return (
        <div className={cn(PAD, block.type === "heading" ? "pb-2.5 pt-5" : "py-1.5")}>
          <RichText
            ref={p.rich}
            html={block.html}
            inline={block.type === "heading"}
            label={block.type === "heading" ? "Heading text" : "Paragraph text"}
            className={block.type === "heading" ? "font-bold" : "[&_a]:text-[#0b4f6c] [&_a]:underline [&_li]:mb-1.5 [&_ol]:mb-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:mb-3 [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-6"}
            style={{ fontFamily: fontStack(s.font), fontSize: s.size, color: s.color, textAlign: s.align, lineHeight: block.type === "heading" ? 1.2 : 1.6 }}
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
          <PhotoView photo={block.photo} label="photo" busy={p.uploading.has(`${block.id}:main`)} onPick={(f) => p.onPickPhoto(block.id, "main", f)} />
        </div>
      );
    case "photos2":
      return (
        <div className="flex flex-col py-2.5 sm:flex-row">
          {(["left", "right"] as const).map((s) => (
            <div key={s} className="w-full sm:w-1/2" onClick={() => p.onPickSide(s)} data-photo-half={s}>
              <PhotoView photo={block[s]} label={`${s} photo`} busy={p.uploading.has(`${block.id}:${s}`)} onPick={(f) => p.onPickPhoto(block.id, s, f)} ratio={0.75} />
            </div>
          ))}
        </div>
      );
    case "button":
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
  }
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
              {FIELDS.map((f) => (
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
        {block.type === "logo" && (
          <select aria-label="Logo size" className="h-8 rounded-md border border-charcoal/15 bg-white px-1.5 text-xs" value={block.width} onChange={(e) => p.update((b) => ({ ...(b as any), width: Number(e.target.value) }))}>
            {LOGO_WIDTHS.map((w) => (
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
          <label className="flex flex-col gap-0.5 text-xs">
            <span className="font-medium text-charcoal">Opens this web page</span>
            <input className="input py-1.5 text-sm" maxLength={500} inputMode="url" value={block.url} onFocus={p.onBeginTextEdit} onChange={(e) => p.update((b) => ({ ...(b as any), url: e.target.value.trim() }), false)} placeholder="https://" />
          </label>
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
