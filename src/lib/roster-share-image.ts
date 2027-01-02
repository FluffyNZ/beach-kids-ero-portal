// Draws the shared roster (p218). Laid out in an 822-unit page and painted
// on a canvas at a fixed size, so the file is the same whatever the screen.
//
// Drawn directly rather than captured from the page: nothing else on screen
// can end up in the file, and iPhones can drop fonts and pictures when a
// page is captured. Nothing here is uploaded.

import { shareTimes, type RosterSheet, type ShareEntry, type ShareTone } from "@/lib/roster-share";

export const PAGE_WIDTH = 822;
const INK = "#292735", MUTED = "#625F6D", LILAC = "#62527E", LINE = "#E8E5EB", HEAD = "#F4F1F8", CANVAS = "#FAF9F6", DASH = "#8F8B99";
const TONE: Record<ShareTone, { bg: string; text: string; dot: string }> = {
  mint: { bg: "#E1F2E9", text: "#1F5B45", dot: "#56A787" },
  blue: { bg: "#E4F0FD", text: "#285879", dot: "#659ED5" },
  rose: { bg: "#FCE8EF", text: "#8C3359", dot: "#D6749A" },
  butter: { bg: "#FFF0CD", text: "#7D5213", dot: "#E0A93B" },
  slate: { bg: "#E9EDF2", text: "#3F4B5C", dot: "#8190A5" },
  peach: { bg: "#FFE6D6", text: "#8A4318", dot: "#E08A52" },
  sand: { bg: "#F0EDE6", text: "#5A5346", dot: "#A79F8E" },
};
const ON_CALL = "#0C4A6E", ON_CALL_LINE = "#7FA9C2";
const AL = { bg: "#ECE3FA", text: "#62458A" }, STAT = { bg: "#F0EDF5", text: "#5D5272" }, LEAVE = { bg: "#F0EDE6", text: "#5A5346" };

type Weight = 400 | 700;
export type ImageKey = "centre" | "coast" | "earlydesk";
export type Op =
  | { t: "rect"; x: number; y: number; w: number; h: number; r: number; fill: string; stroke?: string }
  | { t: "line"; x1: number; x2: number; y: number; color: string }
  | { t: "dot"; x: number; y: number; r: number; color: string }
  | { t: "text"; x: number; y: number; text: string; size: number; weight: Weight; color: string; align: "left" | "center" | "right"; spacing?: number }
  | { t: "image"; key: ImageKey; crop: [number, number, number, number]; x: number; y: number; w: number; h: number; clip?: { x: number; y: number; w: number; h: number; r: number } }
  | { t: "calendar"; x: number; y: number; s: number };
export type Measure = (text: string, size: number, weight: Weight) => number;

const X0 = 33, X1 = 789, NAME_X = 44, NAME_W = 132, COLS = 184.7, COL = 121.2, CELL_W = 115.4, GAP = 6.5;
const colX = (i: number) => COLS + i * COL;
const colMid = (i: number) => colX(i) + CELL_W / 2;
/** Baseline that centres text of this size on `mid`. */
const base = (mid: number, size: number) => mid + size * 0.352;

/** The text on as few lines as fit, smaller if one word is too wide. Never cut off. */
function fit(text: string, width: number, size: number, min: number, weight: Weight, measure: Measure): { lines: string[]; size: number } {
  if (measure(text, size, weight) <= width) return { lines: [text], size };
  let s = size;
  // Spaces first, then after a hyphen that's already there.
  const words = text.trim().split(/\s+/).flatMap((w) => w.split(/(?<=-)(?=\S)/));
  while (s > min && words.some((w) => measure(w, s, weight) > width)) s -= 0.5;
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    let w = word;
    const next = line ? (line.endsWith("-") ? line + w : `${line} ${w}`) : w;
    if (measure(next, s, weight) <= width) { line = next; continue; }
    if (line) lines.push(line);
    // A single word still too wide at the smallest size breaks across lines.
    while (w.length > 1 && measure(w, s, weight) > width) {
      let n = w.length - 1;
      while (n > 1 && measure(`${w.slice(0, n)}-`, s, weight) > width) n--;
      lines.push(`${w.slice(0, n)}-`);
      w = w.slice(n);
    }
    line = w;
  }
  if (line) lines.push(line);
  return { lines, size: s };
}
/** A time range on one line, or two when am and pm make it long, so it stays easy to read. */
function timeLines(t: string, width: number, measure: Measure) {
  const size = shrink(t, width, 21.5, 700, measure);
  const parts = size < 17.5 ? t.split(/(?<=–)/) : [t];
  return parts.map((text) => ({ text, size: parts.length > 1 ? shrink(text, width, 21.5, 700, measure) : size, weight: 700 as Weight, color: INK, gap: 26.5 }));
}
/** One line, smaller if needed. For short things such as times. */
function shrink(text: string, width: number, size: number, weight: Weight, measure: Measure): number {
  const w = measure(text, size, weight);
  return w <= width ? size : Math.floor((size * width * 2) / w) / 2;
}

type Block = { h: number; draw: (x: number, y: number, h: number) => Op[] };

/** One entry in a day's cell: a coloured block that can be taller than usual. */
function entryBlock(e: ShareEntry, minH: number, measure: Measure): Block {
  const inner = CELL_W - 9;
  const lines: { text: string; size: number; weight: Weight; color: string; gap: number; spacing?: number }[] = [];
  let bg = "#FFFFFF", stroke: string | undefined;
  if (e.kind === "shift") {
    const c = TONE[e.tone];
    bg = c.bg;
    lines.push(...timeLines(shareTimes(e.start, e.end), inner, measure));
    const label = fit(e.label, inner, 19.7, 15, 700, measure);
    label.lines.forEach((text) => lines.push({ text, size: label.size, weight: 700, color: c.text, gap: label.size + 5 }));
    if (e.cover) {
      const room = fit(e.cover.label, inner, 16.5, 13.5, 700, measure), when = shareTimes(e.cover.start, e.cover.end);
      room.lines.forEach((text, i) => lines.push({ text, size: room.size, weight: 700, color: c.text, gap: i ? room.size + 4 : room.size + 8 }));
      lines.push({ text: when, size: shrink(when, inner, 16.5, 400, measure), weight: 400, color: INK, gap: 20.5 });
    }
  } else if (e.kind === "on_call") {
    // Outlined, as on the roster, so it never reads as a shift.
    stroke = ON_CALL_LINE;
    if (e.start && e.end) lines.push(...timeLines(shareTimes(e.start, e.end), inner, measure));
    else lines.push({ text: "All day", size: 19.7, weight: 700, color: INK, gap: 26.5 });
    lines.push({ text: "On call", size: 19.7, weight: 700, color: ON_CALL, gap: 24.7 });
  } else if (e.kind === "elsewhere") {
    lines.push({ text: "Other room", size: 17, weight: 400, color: MUTED, gap: 20 });
  } else {
    const c = e.kind === "AL" ? AL : e.kind === "STAT" ? STAT : LEAVE;
    bg = c.bg;
    if (e.kind !== "STAT" && e.start && e.end) {
      lines.push(...timeLines(shareTimes(e.start, e.end), inner, measure));
    }
    lines.push({ text: e.kind === "LEAVE" ? "Leave" : e.kind, size: 20.5, weight: 700, color: c.text, gap: 25, spacing: e.kind === "STAT" ? 0.7 : 0 });
  }
  const height = lines.reduce((n, l) => n + l.gap, 0);
  return {
    h: Math.max(minH, height + 10),
    draw: (x, y, h) => {
      const ops: Op[] = [stroke ? { t: "rect", x: x + 0.75, y: y + 0.75, w: CELL_W - 1.5, h: h - 1.5, r: 9.5, fill: bg, stroke } : { t: "rect", x, y, w: CELL_W, h, r: 10, fill: bg }];
      let top = y + (h - height) / 2;
      for (const l of lines) {
        ops.push({ t: "text", x: x + CELL_W / 2, y: base(top + l.gap / 2, l.size), text: l.text, size: l.size, weight: l.weight, color: l.color, align: "center", spacing: l.spacing });
        top += l.gap;
      }
      return ops;
    },
  };
}

/** The whole page: its height, and everything to draw. */
export function layoutRoster(s: RosterSheet, measure: Measure): { height: number; ops: Op[] } {
  const ops: Op[] = [];
  const text = (t: string, x: number, mid: number, size: number, weight: Weight, color: string, align: "left" | "center" | "right" = "left", spacing?: number) =>
    ops.push({ t: "text", x, y: base(mid, size), text: t, size, weight, color, align, spacing });

  // Heading. The centre's own logo only for that centre; anyone else gets their name.
  const ownLogo = /\bbeach\s*kids\b/i.test(s.centre);
  if (ownLogo) ops.push({ t: "image", key: "centre", crop: [23, 60, 216, 141], x: 31, y: 36, w: 122, h: 79.6 });
  else {
    const n = fit(s.centre, 150, 24, 16, 700, measure);
    n.lines.forEach((l, i) => text(l, X0, 52 + i * (n.size + 5), n.size, 700, INK));
  }
  const title = "Weekly roster", right = 786;
  text(title, right, 55, 38.5, 700, INK, "right");
  let pillEnd = right - measure(title, 38.5, 700) - 21;
  const pill = (label: string, bg: string, color: string) => {
    const w = measure(label, 21, 700) + 36;
    ops.push({ t: "rect", x: pillEnd - w, y: 37, w, h: 37, r: 18.5, fill: bg });
    text(label, pillEnd - w / 2, 55.5, 21, 700, color, "center");
    pillEnd -= w + 9;
  };
  if (s.status === "Approved") pill("Approved", "#E1F2E9", "#245843");
  else pill("Draft", "#FFF0CD", "#804C12");
  if (s.needsReview) pill("Needs review", "#FFE6D6", "#8A4318");
  const sub = fit(`${s.centre}  ·  ${s.range}`, right - 175, 23, 18, 400, measure);
  let y = 99;
  sub.lines.forEach((l) => { text(l, right, y, sub.size, 400, MUTED, "right"); y += sub.size + 6; });
  if (s.roomOnly) fit(`${s.roomOnly} only`, right - 175, 21, 16, 700, measure).lines.forEach((l) => { text(l, right, y, 21, 700, LILAC, "right"); y += 27; });
  y = Math.max(137, y + 8);

  // Closures and short days.
  if (s.notices.length) {
    const width = 530;
    const rows = s.notices.map((n) => {
      const dateW = measure(n.when, 23, 700) + 37;
      const own = dateW + 120 > width;
      return { n, dateW, own, body: fit(n.text, own ? width : width - dateW, 23, 18, 400, measure) };
    });
    const h = Math.max(80, 50 + rows.reduce((t, r) => t + (r.body.lines.length + (r.own ? 1 : 0)) * 30, 0));
    ops.push({ t: "rect", x: X0, y, w: X1 - X0, h, r: 17, fill: "#EEE8F4" });
    ops.push({ t: "image", key: "coast", crop: [0, 0, 864, 462], x: X1 - 150, y: y + h - 80, w: 150, h: 80, clip: { x: X0, y, w: X1 - X0, h, r: 17 } });
    let mid = y + 40;
    if (rows.length === 1 && rows[0].body.lines.length + (rows[0].own ? 1 : 0) === 1) mid = y + h / 2;
    ops.push({ t: "calendar", x: 56, y: mid - 12, s: 24 });
    for (const r of rows) {
      text(r.n.when, 97, mid, 23, 700, LILAC);
      if (r.own) mid += 30;
      else ops.push({ t: "dot", x: 97 + r.dateW - 18, y: mid, r: 2.3, color: "#9A8ABF" });
      r.body.lines.forEach((l) => { text(l, r.own ? 97 : 97 + r.dateW, mid, r.body.size, 400, INK); mid += 30; });
    }
    y += h + 21;
  }

  const heads = (label: string, h: number) => {
    ops.push({ t: "rect", x: X0, y, w: X1 - X0, h, r: 10, fill: HEAD });
    text(label, NAME_X, y + h / 2, 23, 700, LILAC);
    s.heads.forEach((d, i) => text(d, colMid(i), y + h / 2, shrink(d, CELL_W, 23, 700, measure), 700, LILAC, "center"));
    y += h;
  };

  if (s.counts) {
    heads("Children", 54);
    s.counts.rooms.forEach((r, i) => {
      if (i) ops.push({ t: "line", x1: NAME_X, x2: 778, y, color: LINE });
      const n = fit(r.name, NAME_W - 19, 22, 16, 700, measure), h = Math.max(44.5, n.lines.length * (n.size + 4) + 16);
      ops.push({ t: "dot", x: 52, y: y + h / 2, r: 6, color: TONE[r.tone].dot });
      n.lines.forEach((l, k) => text(l, 71, y + h / 2 + (k - (n.lines.length - 1) / 2) * (n.size + 4), n.size, 700, INK));
      r.days.forEach((v, d) => text(String(v), colMid(d), y + h / 2, 23, 400, INK, "center"));
      y += h;
    });
    if (s.counts.total) {
      ops.push({ t: "line", x1: NAME_X, x2: 778, y, color: LINE });
      text("Whole centre", NAME_X, y + 22.5, 21, 700, INK);
      s.counts.total.forEach((v, d) => text(String(v), colMid(d), y + 22.5, 23.5, 700, LILAC, "center"));
      y += 44.5;
    }
    y += 15;
  }

  heads("Staff", 56);
  y += 9;
  const minH = s.counts ? 62 : 67.5;
  s.rows.forEach((row, i) => {
    const name = fit(row.name, NAME_W, 23, 16, 700, measure);
    const stacks = row.days.map((d) => d.map((e) => entryBlock(e, minH, measure)));
    const stackH = (b: Block[]) => b.reduce((n, x) => n + x.h, 0) + Math.max(0, b.length - 1) * 4;
    const h = Math.max(minH, name.lines.length * (name.size + 5) + 10, ...stacks.map(stackH));
    if (i) ops.push({ t: "line", x1: NAME_X, x2: 172, y: y - GAP / 2, color: LINE });
    name.lines.forEach((l, k) => text(l, NAME_X, y + h / 2 + (k - (name.lines.length - 1) / 2) * (name.size + 5), name.size, 700, INK));
    stacks.forEach((blocks, d) => {
      if (!blocks.length) return ops.push({ t: "line", x1: colMid(d) - 8.5, x2: colMid(d) + 8.5, y: y + h / 2, color: DASH });
      // A lone entry fills its row, so columns stay even beside a split day.
      const extra = (h - stackH(blocks)) / blocks.length;
      let top = y;
      blocks.forEach((b) => { ops.push(...b.draw(colX(d), top, b.h + extra)); top += b.h + extra + 4; });
    });
    y += h + GAP;
  });

  // Key.
  y += 10;
  ops.push({ t: "line", x1: 39, x2: 783, y, color: LINE });
  const mid = y + 31;
  const key = (x: number, code: string, c: { bg: string; text: string }, label: string, spacing = 0) => {
    const w = measure(code, 17.5, 700) + spacing * code.length + 22;
    ops.push({ t: "rect", x, y: mid - 16.5, w, h: 33, r: 6, fill: c.bg });
    text(code, x + w / 2, mid, 17.5, 700, c.text, "center", spacing);
    text(label, x + w + 10, mid, 19, 400, MUTED);
  };
  key(45, "AL", AL, "Annual leave");
  key(291, "STAT", STAT, "Statutory holiday", 0.6);
  ops.push({ t: "line", x1: 637, x2: 650, y: mid, color: INK });
  text("No shift", 667, mid, 19, 400, MUTED);
  const sheetBottom = mid + 39;
  ops.unshift({ t: "rect", x: 9, y: 9, w: 804, h: sheetBottom - 9, r: 17, fill: "#FFFFFF", stroke: LINE });
  ops.push({ t: "image", key: "earlydesk", crop: [0, 0, 276, 56], x: (PAGE_WIDTH - 128) / 2, y: sheetBottom + 17, w: 128, h: 26 });
  return { height: Math.ceil(sheetBottom + 58), ops };
}

// ---------------------------------------------------------------------------
// Painting (browser only)
// ---------------------------------------------------------------------------

const FONT = "Roster DM Sans";
const IMAGES: Record<ImageKey, string> = { centre: "/email/beach-kids.png", coast: "/email/coast-lilac.png", earlydesk: "/email/earlydesk.png" };
/** Largest canvas an iPhone will draw, with a little room to spare. */
const MAX_PIXELS = 16_000_000;

let assets: Promise<Record<ImageKey, HTMLImageElement>> | null = null;
/** Fonts and pictures, loaded once. A failure is forgotten, so trying again really tries again. */
function loadAssets() {
  assets ??= (async () => {
    const fonts = ([400, 700] as const).map(async (w) => document.fonts.add(await new FontFace(FONT, `url(/email/dm-sans-${w}.woff)`, { weight: String(w) }).load()));
    const images = (Object.keys(IMAGES) as ImageKey[]).map(async (k) => {
      const img = new Image();
      img.src = IMAGES[k];
      await img.decode();
      return [k, img] as const;
    });
    await Promise.all(fonts);
    return Object.fromEntries(await Promise.all(images)) as Record<ImageKey, HTMLImageElement>;
  })();
  assets.catch(() => (assets = null));
  return assets;
}

const font = (size: number, weight: Weight) => `${weight} ${size}px "${FONT}"`;

function paint(ctx: CanvasRenderingContext2D, ops: Op[], images: Record<ImageKey, HTMLImageElement>) {
  const box = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  for (const o of ops) {
    if (o.t === "rect") {
      box(o.x, o.y, o.w, o.h, o.r);
      ctx.fillStyle = o.fill;
      ctx.fill();
      if (o.stroke) { ctx.strokeStyle = o.stroke; ctx.lineWidth = o.stroke === LINE ? 1 : 1.5; ctx.stroke(); }
    } else if (o.t === "line") {
      ctx.fillStyle = o.color;
      ctx.fillRect(o.x1, o.y - 0.5, o.x2 - o.x1, o.color === LINE ? 1 : 1.5);
    } else if (o.t === "dot") {
      ctx.beginPath();
      ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
      ctx.fillStyle = o.color;
      ctx.fill();
    } else if (o.t === "image") {
      ctx.save();
      if (o.clip) { box(o.clip.x, o.clip.y, o.clip.w, o.clip.h, o.clip.r); ctx.clip(); }
      ctx.drawImage(images[o.key], ...o.crop, o.x, o.y, o.w, o.h);
      ctx.restore();
    } else if (o.t === "calendar") {
      ctx.strokeStyle = LILAC;
      ctx.lineWidth = 1.9;
      ctx.lineCap = "round";
      box(o.x + 1.5, o.y + 3.5, o.s - 3, o.s - 5, 3.5);
      ctx.stroke();
      ctx.beginPath();
      for (const [x1, y1, x2, y2] of [[1.5, 9.5, o.s - 1.5, 9.5], [7.5, 1, 7.5, 6], [o.s - 7.5, 1, o.s - 7.5, 6]]) { ctx.moveTo(o.x + x1, o.y + y1); ctx.lineTo(o.x + x2, o.y + y2); }
      ctx.stroke();
    } else {
      ctx.font = font(o.size, o.weight);
      ctx.fillStyle = o.color;
      ctx.textBaseline = "alphabetic";
      if (!o.spacing) { ctx.textAlign = o.align; ctx.fillText(o.text, o.x, o.y); continue; }
      ctx.textAlign = "left";
      let x = o.x - (ctx.measureText(o.text).width + o.spacing * (o.text.length - 1)) / 2;
      for (const ch of o.text) { ctx.fillText(ch, x, o.y); x += ctx.measureText(ch).width + o.spacing; }
    }
  }
}

export class RosterTooLargeError extends Error {}

/** The finished JPEG. The same file is previewed, downloaded and shared. */
export async function drawRosterJpeg(sheet: RosterSheet): Promise<{ blob: Blob; width: number; height: number }> {
  const images = await loadAssets();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  const { height, ops } = layoutRoster(sheet, (t, size, weight) => { ctx.font = font(size, weight); return ctx.measureText(t).width; });
  const scale = Math.min(2.5, Math.sqrt(MAX_PIXELS / (PAGE_WIDTH * height)));
  // Below this the smallest text stops being readable, so say so rather than drop anyone.
  if (scale < 1.5) throw new RosterTooLargeError("too large");
  canvas.width = Math.round(PAGE_WIDTH * scale);
  canvas.height = Math.round(height * scale);
  ctx.fillStyle = CANVAS;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.imageSmoothingQuality = "high";
  paint(ctx, ops, images);
  const size = { width: canvas.width, height: canvas.height };
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.93));
  // Gives the memory back straight away on phones.
  canvas.width = canvas.height = 0;
  if (!blob || blob.type !== "image/jpeg") throw new Error("encode");
  return { blob, ...size };
}
