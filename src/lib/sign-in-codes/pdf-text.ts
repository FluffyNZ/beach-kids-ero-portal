import "server-only";
import { inflateSync } from "node:zlib";

// A small, dependency-free reader for the text in a PDF report, with where
// each piece of text sits on the page. Written for the "Children Contacts"
// report the old sign-in system exports, but it only uses standard PDF
// features (objects, Flate streams, Type0/Identity fonts with a ToUnicode
// map, simple fonts, and the usual text and position operators). Anything
// it can't read is skipped, never guessed. Nothing is written anywhere.

export type PdfTextItem = { page: number; x: number; y: number; text: string };

type Obj = { dict: string; stream: Buffer | null };

const latin = (b: Buffer) => b.toString("latin1");

function readObjects(pdf: Buffer): Map<number, Obj> {
  const s = latin(pdf);
  const out = new Map<number, Obj>();
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  const starts: Array<{ num: number; at: number; bodyAt: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) starts.push({ num: Number(m[1]), at: m.index, bodyAt: m.index + m[0].length });
  const lengths = new Map<number, string>();
  for (let i = 0; i < starts.length; i++) {
    const { num, bodyAt } = starts[i];
    const end = i + 1 < starts.length ? starts[i + 1].at : s.length;
    const body = s.slice(bodyAt, end);
    const si = body.search(/\bstream\r?\n/);
    if (si < 0) { out.set(num, { dict: body.replace(/endobj[\s\S]*$/, ""), stream: null }); lengths.set(num, body); continue; }
    const dict = body.slice(0, si);
    const dataAt = bodyAt + si + body.slice(si).match(/^stream\r?\n/)![0].length;
    out.set(num, { dict, stream: null });
    (out.get(num) as any)._dataAt = dataAt;
    (out.get(num) as any)._end = end;
  }
  // Second pass: streams, now that indirect /Length values can be looked up.
  for (const [num, o] of Array.from(out.entries())) {
    const dataAt = (o as any)._dataAt as number | undefined;
    if (dataAt === undefined) continue;
    let len = NaN;
    const direct = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(o.dict);
    const ref = /\/Length\s+(\d+)\s+\d+\s+R/.exec(o.dict);
    if (ref) len = Number(/^\s*(\d+)/.exec(out.get(Number(ref[1]))?.dict ?? "")?.[1]);
    else if (direct) len = Number(direct[1]);
    let raw: Buffer;
    if (Number.isFinite(len) && dataAt + len <= pdf.length) raw = pdf.subarray(dataAt, dataAt + len);
    else {
      const endAt = s.indexOf("endstream", dataAt);
      if (endAt < 0) continue;
      raw = pdf.subarray(dataAt, endAt).subarray(0);
    }
    o.stream = decodeStream(o.dict, raw);
    delete (o as any)._dataAt; delete (o as any)._end;
  }
  return out;
}

/** ASCII85 (Adobe), as some PDF makers wrap their streams in it. */
function ascii85(b: Buffer): Buffer {
  const s = latin(b).replace(/\s+/g, "").replace(/^<~/, "").replace(/~>.*$/, "");
  const out: number[] = [];
  let group: number[] = [];
  const emit = (g: number[], n: number) => {
    let v = 0;
    for (let i = 0; i < 5; i++) v = v * 85 + (g[i] ?? 84);
    const bytes = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    out.push(...bytes.slice(0, n));
  };
  for (const ch of s) {
    if (ch === "z" && group.length === 0) { out.push(0, 0, 0, 0); continue; }
    const c = ch.charCodeAt(0) - 33;
    if (c < 0 || c > 84) continue;
    group.push(c);
    if (group.length === 5) { emit(group, 4); group = []; }
  }
  if (group.length) emit(group, group.length - 1);
  return Buffer.from(out);
}

/** Applies the stream's filters in order. Only Flate and ASCII85 are read; anything else is skipped. */
function decodeStream(dict: string, raw: Buffer): Buffer | null {
  const m = /\/Filter\s*(\[[^\]]*\]|\/\w+)/.exec(dict);
  if (!m) return raw;
  const names = Array.from(m[1].matchAll(/\/(\w+)/g)).map((x) => x[1]);
  let data = raw;
  for (const f of names) {
    try {
      if (f === "FlateDecode" || f === "Fl") data = inflateSync(data);
      else if (f === "ASCII85Decode" || f === "A85") data = ascii85(data);
      else return null;
    } catch { return null; }
  }
  return data;
}

const refNum = (dict: string, key: string): number | null => {
  const m = new RegExp(`/${key}\\s+(\\d+)\\s+\\d+\\s+R`).exec(dict);
  return m ? Number(m[1]) : null;
};

/** The text of a dictionary value that may be inline (<< … >>) or a reference. */
function subDict(objs: Map<number, Obj>, dict: string, key: string): string {
  const ref = refNum(dict, key);
  if (ref !== null) return objs.get(ref)?.dict ?? "";
  const at = dict.search(new RegExp(`/${key}\\s*<<`));
  if (at < 0) return "";
  let depth = 0, i = dict.indexOf("<<", at);
  const from = i;
  for (; i < dict.length - 1; i++) {
    if (dict[i] === "<" && dict[i + 1] === "<") { depth++; i++; }
    else if (dict[i] === ">" && dict[i + 1] === ">") { depth--; i++; if (depth === 0) return dict.slice(from, i + 1); }
  }
  return "";
}

function pageList(objs: Map<number, Obj>): number[] {
  const catalog = Array.from(objs.entries()).find(([, o]) => /\/Type\s*\/Catalog\b/.test(o.dict));
  const root = catalog ? refNum(catalog[1].dict, "Pages") : null;
  const out: number[] = [];
  const walk = (n: number, depth: number) => {
    const o = objs.get(n);
    if (!o || depth > 20) return;
    if (/\/Type\s*\/Page\b/.test(o.dict)) { out.push(n); return; }
    const kids = /\/Kids\s*\[([^\]]*)\]/.exec(o.dict);
    if (kids) for (const k of Array.from(kids[1].matchAll(/(\d+)\s+\d+\s+R/g))) walk(Number(k[1]), depth + 1);
  };
  if (root !== null) walk(root, 0);
  return out;
}

type Font = { two: boolean; map: Map<number, string> };

function readFont(objs: Map<number, Obj>, n: number): Font {
  const o = objs.get(n);
  const two = /\/Subtype\s*\/Type0/.test(o?.dict ?? "");
  const map = new Map<number, string>();
  const tu = o ? refNum(o.dict, "ToUnicode") : null;
  const cm = tu !== null ? objs.get(tu)?.stream : null;
  if (cm) {
    const s = latin(cm);
    const hex = (h: string) => { const b = Buffer.from(h.length % 2 ? "0" + h : h, "hex"); let t = ""; for (let i = 0; i + 1 < b.length; i += 2) t += String.fromCharCode(b.readUInt16BE(i)); return b.length === 1 ? String.fromCharCode(b[0]) : t; };
    for (const blk of Array.from(s.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)))
      for (const p of Array.from(blk[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g))) map.set(parseInt(p[1], 16), hex(p[2]));
    for (const blk of Array.from(s.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))) {
      for (const p of Array.from(blk[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(\[[^\]]*\]|<[0-9A-Fa-f]+>)/g))) {
        const a = parseInt(p[1], 16), b = parseInt(p[2], 16);
        if (b - a > 5000) continue;
        if (p[3].startsWith("[")) {
          const list = Array.from(p[3].matchAll(/<([0-9A-Fa-f]+)>/g)).map((x) => x[1]);
          for (let g = a; g <= b && g - a < list.length; g++) map.set(g, hex(list[g - a]));
        } else {
          const base = hex(p[3].slice(1, -1));
          const last = base.charCodeAt(base.length - 1);
          for (let g = a; g <= b; g++) map.set(g, base.slice(0, -1) + String.fromCharCode(last + (g - a)));
        }
      }
    }
  }
  return { two, map };
}

function decode(font: Font | undefined, bytes: Buffer): string {
  if (!font) return "";
  let t = "";
  if (font.two) for (let i = 0; i + 1 < bytes.length; i += 2) t += font.map.get(bytes.readUInt16BE(i)) ?? "";
  else for (const b of Array.from(bytes)) t += font.map.get(b) ?? (b >= 32 && b < 127 ? String.fromCharCode(b) : "");
  return t;
}

type M = [number, number, number, number, number, number];
const mul = (a: M, b: M): M => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
const I: M = [1, 0, 0, 1, 0, 0];

/** Literal (…) string to bytes. */
function literal(s: string): Buffer {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== "\\") { out.push(c.charCodeAt(0) & 255); continue; }
    const n = s[++i];
    if (n === undefined) break;
    const esc: Record<string, number> = { n: 10, r: 13, t: 9, b: 8, f: 12, "(": 40, ")": 41, "\\": 92 };
    if (n in esc) out.push(esc[n]);
    else if (/[0-7]/.test(n)) { let o = n; while (o.length < 3 && /[0-7]/.test(s[i + 1] ?? "")) o += s[++i]; out.push(parseInt(o, 8) & 255); }
    else if (n === "\r" || n === "\n") { if (n === "\r" && s[i + 1] === "\n") i++; }
    else out.push(n.charCodeAt(0) & 255);
  }
  return Buffer.from(out);
}

function runContent(content: string, fonts: Map<string, Font>, page: number, items: PdfTextItem[]) {
  // Tokens: numbers, names, strings, hex strings, arrays' brackets and operators.
  const tok = /(\((?:\\[\s\S]|[^\\()]|\((?:\\[\s\S]|[^\\()])*\))*\))|<([0-9A-Fa-f\s]*)>|(\/[^\s/\[\]()<>{}%]+)|(-?\d*\.?\d+(?:[eE]-?\d+)?)|(\[|\])|([A-Za-z'"*][A-Za-z0-9'"*]*)|%[^\n\r]*/g;
  let ctm: M = I;
  const stack: M[] = [];
  let tm: M = I, tlm: M = I, font: Font | undefined, size = 1, leading = 0;
  let operands: Array<number | string | Buffer | Array<number | Buffer>> = [];
  let arr: Array<number | Buffer> | null = null;
  let cur: { x: number; y: number; text: string } | null = null;
  const flush = () => { if (cur && cur.text.trim()) items.push({ page, x: Math.round(cur.x * 10) / 10, y: Math.round(cur.y * 10) / 10, text: cur.text }); cur = null; };
  const show = (bytes: Buffer) => {
    const t = decode(font, bytes);
    if (!cur) { const m = mul(tm, ctm); cur = { x: m[4], y: m[5], text: "" }; }
    cur.text += t;
  };
  let m: RegExpExecArray | null;
  while ((m = tok.exec(content))) {
    if (m[1] !== undefined) { const b = literal(m[1].slice(1, -1)); arr ? arr.push(b) : operands.push(b); continue; }
    if (m[2] !== undefined) { const h = m[2].replace(/\s+/g, ""); const b = Buffer.from(h.length % 2 ? h + "0" : h, "hex"); arr ? arr.push(b) : operands.push(b); continue; }
    if (m[3] !== undefined) { operands.push(m[3].slice(1)); continue; }
    if (m[4] !== undefined) { const v = Number(m[4]); arr ? arr.push(v) : operands.push(v); continue; }
    if (m[5] === "[") { arr = []; continue; }
    if (m[5] === "]") { operands.push(arr ?? []); arr = null; continue; }
    const op = m[6];
    if (!op) continue;
    const n = (i: number) => Number(operands[operands.length - 1 - i]);
    switch (op) {
      case "q": stack.push(ctm); break;
      case "Q": ctm = stack.pop() ?? I; break;
      case "cm": ctm = mul([n(5), n(4), n(3), n(2), n(1), n(0)], ctm); break;
      case "BT": tm = I; tlm = I; flush(); break;
      case "ET": flush(); break;
      case "Tf": font = fonts.get(String(operands[operands.length - 2])); size = n(0); break;
      case "TL": leading = n(0); break;
      case "Tm": tm = tlm = [n(5), n(4), n(3), n(2), n(1), n(0)]; break;
      case "Td": case "TD": {
        tlm = mul([1, 0, 0, 1, n(1), n(0)], tlm); tm = tlm;
        if (op === "TD") leading = -n(0);
        break;
      }
      case "T*": tlm = mul([1, 0, 0, 1, 0, -leading], tlm); tm = tlm; flush(); break;
      case "Tj": case "'": case '"': { const b = operands[operands.length - 1]; if (Buffer.isBuffer(b)) show(b); break; }
      case "TJ": { const a = operands[operands.length - 1]; if (Array.isArray(a)) for (const x of a) if (Buffer.isBuffer(x)) show(x); break; }
    }
    operands = [];
    void size;
  }
  flush();
}

/** Every piece of text in the PDF, page by page, with its position (y grows down the page). */
export function pdfTextItems(pdf: Buffer): PdfTextItem[] {
  if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("not_a_pdf");
  const objs = readObjects(pdf);
  const items: PdfTextItem[] = [];
  pageList(objs).forEach((pn, pageIndex) => {
    const page = objs.get(pn)!;
    const res = subDict(objs, page.dict, "Resources");
    const fontDict = subDict(objs, res, "Font");
    const fonts = new Map<string, Font>();
    for (const f of Array.from(fontDict.matchAll(/\/([^\s/]+)\s+(\d+)\s+\d+\s+R/g))) fonts.set(f[1], readFont(objs, Number(f[2])));
    const contents: number[] = [];
    const single = refNum(page.dict, "Contents");
    if (single !== null) contents.push(single);
    else { const a = /\/Contents\s*\[([^\]]*)\]/.exec(page.dict); if (a) for (const r of Array.from(a[1].matchAll(/(\d+)\s+\d+\s+R/g))) contents.push(Number(r[1])); }
    const text = contents.map((c) => objs.get(c)?.stream).filter((b): b is Buffer => Boolean(b)).map(latin).join("\n");
    const before = items.length;
    runContent(text, fonts, pageIndex + 1, items);
    // y grows down the page: PDF's y grows up, unless the report already flipped it.
    const mediabox = /\/MediaBox\s*\[\s*[-\d.]+\s+[-\d.]+\s+[-\d.]+\s+([-\d.]+)\s*\]/.exec(page.dict);
    const h = mediabox ? Number(mediabox[1]) : 0;
    for (let i = before; i < items.length; i++) items[i].y = Math.round((h - items[i].y) * 10) / 10;
  });
  return items;
}
