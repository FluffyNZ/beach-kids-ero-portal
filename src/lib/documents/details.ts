// Editing a stored document's details (0151): naming and the warnings shown
// before a category change. Pure, so it can be unit tested. The stored file
// is never touched; only its details change.

/** The extension of a file name, with its dot (".jpg"), or "" when none. */
export function fileExtension(filename: string): string {
  const m = /(\.[A-Za-z0-9]{1,8})$/.exec(filename.trim());
  return m ? m[1] : "";
}

/** The name without its extension, for editing. */
export function nameWithoutExtension(filename: string): string {
  const ext = fileExtension(filename);
  return ext ? filename.trim().slice(0, -ext.length) : filename.trim();
}

export type NameCheck = { ok: true; name: string } | { ok: false; error: string };

/** Builds the new name from what was typed, always keeping the original
 * file's extension (so "KiwiSaver form" on Scan_1.jpg becomes
 * "KiwiSaver form.jpg", and typing ".pdf" can't change what the file is). */
export function buildDocumentName(typed: string, originalFilename: string): NameCheck {
  const ext = fileExtension(originalFilename);
  let base = typed.replace(/\s+/g, " ").trim();
  // Someone typed the extension themselves: don't double it.
  if (ext && base.toLowerCase().endsWith(ext.toLowerCase())) base = base.slice(0, -ext.length).trim();
  if (!base) return { ok: false, error: "Enter a name for the document." };
  if (/[\\/]/.test(base)) return { ok: false, error: "A name can't contain / or \\." };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(base)) return { ok: false, error: "Remove the special characters from the name." };
  const name = base + ext;
  if (name.length > 200) return { ok: false, error: "Keep the name under 200 characters." };
  return { ok: true, name };
}

/** What a document is called: its new name, or the file name it arrived with. */
export function documentName(d: { display_name?: string | null; original_filename: string }): string {
  return d.display_name?.trim() ? d.display_name : d.original_filename;
}

export type LinkKind = "safety_check" | "practising_certificate" | "teaching_qualification";

export type ImpactInput = {
  /** Documents being moved: their current category. */
  moving: { id: string; category: string }[];
  to: string;
  /** Every document this person has: id and category. */
  all: { id: string; category: string }[];
  /** This person's required categories. */
  required: string[];
  /** Required categories that count as on file without a document (protected Police vet, recorded safety check). */
  coveredElsewhere: string[];
  /** Records that point to one of the moving documents. */
  links: { document_id: string; kind: LinkKind }[];
  label: (category: string) => string;
};

export type Impact = { tone: "warning" | "info"; text: string };

/** The warnings for moving documents to another category. Nothing here
 * blocks the move; it says what will change so it isn't a surprise. */
export function categoryChangeImpact(i: ImpactInput): Impact[] {
  const out: Impact[] = [];
  const movingIds = new Set(i.moving.map((m) => m.id).filter((id) => i.moving.find((m) => m.id === id)!.category !== i.to));
  if (movingIds.size === 0) return out;
  const remaining = i.all.filter((d) => !movingIds.has(d.id));
  const has = (cat: string) => remaining.some((d) => d.category === cat) || i.coveredElsewhere.includes(cat);
  const from = Array.from(new Set(i.moving.filter((m) => movingIds.has(m.id)).map((m) => m.category)));

  for (const cat of from) {
    if (i.required.includes(cat) && !has(cat)) {
      out.push({ tone: "warning", text: `${i.label(cat)} will show as missing for this person, because no other file is on file for it.` });
    }
  }
  if (i.required.includes(i.to) && !i.all.some((d) => d.category === i.to && !movingIds.has(d.id)) && !i.coveredElsewhere.includes(i.to)) {
    out.push({ tone: "info", text: `${i.label(i.to)} will count as on file for this person's required documents.` });
  }
  if (i.to === "safety_check") {
    out.push({ tone: "warning", text: "Filing a document under Safety Checking doesn't record or complete a safety check. Record the check itself under Safety checking." });
  }
  if (i.to === "police_vet") {
    out.push({ tone: "info", text: "Police vet results belong in protected storage. This file stays an ordinary document until it's moved there under Police vet results." });
  }
  if (i.to === "contract" || from.includes("contract")) {
    out.push({ tone: "info", text: i.to === "contract" ? "Contracts can only be seen by admin logins." : "This file will no longer be limited to admin logins." });
  }
  const kinds = new Set(i.links.filter((l) => movingIds.has(l.document_id)).map((l) => l.kind));
  const linkText: Record<LinkKind, string> = {
    safety_check: "a safety check record",
    practising_certificate: "a practising certificate record",
    teaching_qualification: "a teaching qualification record",
  };
  for (const k of Array.from(kinds)) {
    out.push({ tone: "warning", text: `This file is attached to ${linkText[k]}. The record and its link stay exactly as they are.` });
  }
  return out;
}

/** Categories offered when changing a document's category: the current ones,
 * plus the document's own (so an older category is never silently lost). */
export function categoryChoices(all: readonly string[], current: string | null, canUseContract: boolean): string[] {
  const list = all.filter((c) => c !== "contract" || canUseContract);
  if (current && !list.includes(current)) list.push(current);
  return list;
}
