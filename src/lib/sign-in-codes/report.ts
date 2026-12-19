// Turns the text of a "Children Contacts" report (child, contact, PIN) into
// rows, and matches each row to a contact on the right child in Earlydesk.
// Pure: no database, no logging. Names are matched exactly (ignoring case,
// accents/macrons, spacing and punctuation); nothing is matched by a similar
// name, and a row that matches more than one contact is not matched at all.

export type ReportRow = { row: number; child: string; contact: string; code: string };
type Item = { page: number; x: number; y: number; text: string };

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** Rows from the report's positioned text. Needs a header with Name, Contact and Pin (or Code) columns. */
export function rowsFromReport(items: Item[]): ReportRow[] {
  const rows: ReportRow[] = [];
  const pages = Array.from(new Set(items.map((i) => i.page))).sort((a, b) => a - b);
  let child = "";
  for (const page of pages) {
    const mine = items.filter((i) => i.page === page);
    // Lines: text within 3 points of the same height.
    const lines: Item[][] = [];
    for (const it of [...mine].sort((a, b) => a.y - b.y || a.x - b.x)) {
      const last = lines[lines.length - 1];
      if (last && Math.abs(last[0].y - it.y) <= 3) last.push(it); else lines.push([it]);
    }
    const header = lines.find((l) => {
      const words = l.map((i) => clean(i.text).toLowerCase());
      return words.includes("name") && words.includes("contact") && (words.includes("pin") || words.includes("code"));
    });
    if (!header) continue;
    const colX = (w: string[]) => header.find((i) => w.includes(clean(i.text).toLowerCase()))!.x;
    const cols = [colX(["name"]), colX(["contact"]), colX(["pin", "code"])];
    const colOf = (x: number) => (x + 8 >= cols[2] ? 2 : x + 8 >= cols[1] ? 1 : 0);
    for (const line of lines) {
      if (line[0].y <= header[0].y + 1) continue;
      const cell = ["", "", ""];
      for (const it of [...line].sort((a, b) => a.x - b.x)) cell[colOf(it.x)] += it.text;
      const [name, contact, code] = cell.map(clean);
      if (name) child = name;
      if (!contact) continue;
      rows.push({ row: rows.length + 1, child, contact, code: code.replace(/\s+/g, "") });
    }
  }
  return rows;
}

/** CSV with a header row: child, contact (or name), and pin or code. */
export function rowsFromCsv(text: string): ReportRow[] {
  const lines: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c === '"' && s[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c; continue; }
    if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(field); lines.push(row); row = []; field = ""; }
    else field += c;
  }
  if (field || row.length) { row.push(field); lines.push(row); }
  const head = (lines.shift() ?? []).map((h) => clean(h).toLowerCase());
  const at = (names: string[]) => head.findIndex((h) => names.includes(h));
  const ci = at(["child", "child name", "name"]), ki = at(["contact", "contact name", "parent", "caregiver", "adult"]), pi = at(["pin", "code", "sign-in code", "sign in code"]);
  if (ci < 0 || ki < 0 || pi < 0) throw new Error("csv_headers");
  const out: ReportRow[] = [];
  let child = "";
  for (const l of lines) {
    if (l.every((x) => !clean(x))) continue;
    if (clean(l[ci] ?? "")) child = clean(l[ci]);
    const contact = clean(l[ki] ?? "");
    if (!contact) continue;
    out.push({ row: out.length + 1, child, contact, code: (l[pi] ?? "").replace(/\s+/g, "") });
  }
  return out;
}

export const foldName = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]+/g, " ").trim();

export type ContactForMatch = { id: string; childId: string; childName: string; childPreferred: string | null; fullName: string; personId: string | null; restricted: boolean };

export type MatchedRow = ReportRow & { contactId: string | null; childId: string | null; personKey: string | null; why: string | null };

/** Each row to exactly one contact, or none with the reason. */
export function matchRows(rows: ReportRow[], contacts: ContactForMatch[]): MatchedRow[] {
  const childKeys = new Map<string, Set<string>>();
  for (const c of contacts) {
    const keys = [foldName(c.childName)];
    // Their preferred first name with the rest of their name ("Lily Preferred" for Elizabeth Preferred).
    if (c.childPreferred) { const parts = foldName(c.childName).split(" "); keys.push([foldName(c.childPreferred), ...parts.slice(1)].join(" ")); }
    for (const k of keys) { if (!childKeys.has(k)) childKeys.set(k, new Set()); childKeys.get(k)!.add(c.childId); }
  }
  return rows.map((r) => {
    const kids = childKeys.get(foldName(r.child));
    if (!kids || kids.size === 0) return { ...r, contactId: null, childId: null, personKey: null, why: "No child with this name in Earlydesk" };
    if (kids.size > 1) return { ...r, contactId: null, childId: null, personKey: null, why: "More than one child with this name" };
    const childId = Array.from(kids)[0];
    const hits = contacts.filter((c) => c.childId === childId && foldName(c.fullName) === foldName(r.contact));
    if (hits.length === 0) return { ...r, contactId: null, childId, personKey: null, why: "Not one of this child's contacts in Earlydesk" };
    if (hits.length > 1) return { ...r, contactId: null, childId, personKey: null, why: "This child has two contacts with this name" };
    const c = hits[0];
    return { ...r, contactId: c.id, childId, personKey: c.personId ?? `contact:${c.id}`, why: null };
  });
}
