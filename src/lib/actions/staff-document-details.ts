"use server";

// Edit a staff document's details without re-uploading it (0151): name,
// category, dates and notes, one at a time or several together. The stored
// file, its original name and its upload date never change; the database
// records every change in staff_document_events and refuses anything else
// (staff_documents_details_guard). Management logins only; contracts admin only.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isAuthorisedManagement, managementOnly } from "@/lib/data/profiles";
import { getRequiredStaffDocumentCategories, STAFF_DOCUMENT_CATEGORY_LABEL } from "@/lib/constants";
import { buildDocumentName, categoryChangeImpact, type Impact, type LinkKind } from "@/lib/documents/details";
import { policeVetOnFile } from "@/lib/data/police-vets";
import { safetyCheckOnFile } from "@/lib/data/safety-checks";
import { STAFF_EDITABLE_DOCUMENT_CATEGORIES } from "@/lib/documents/staff-categories";
import type { StaffDocumentCategory } from "@/lib/supabase/database.types";

export type DocumentDetailsFields = {
  name: string;
  category: string;
  document_date: string | null;
  expiry_date: string | null;
  notes: string | null;
};

export type DocumentActionResult = { ok: true } | { ok: false; error: string };

const NEEDS_UPDATE = "Editing document details needs the latest database update (0151).";
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function friendly(message: string | undefined): string {
  const m = message ?? "";
  if (/staff_document_contract_admin_only/.test(m)) return "Only admin logins can change contracts or move a document into Contract.";
  if (/staff_document_changed_elsewhere/.test(m)) return "Someone else changed this document a moment ago. Close this window and try again.";
  if (/staff_document_file_is_permanent/.test(m)) return "The stored file can't be changed. Upload a new version instead.";
  if (/staff_documents_display_name/.test(m)) return "That name can't be used. Keep it under 200 characters, without / or \\.";
  if (/version|display_name|staff_documents_set_category|schema cache|does not exist/i.test(m)) return NEEDS_UPDATE;
  return "Couldn't save the changes. Please try again.";
}

function validCategory(c: string): c is StaffDocumentCategory {
  return (STAFF_EDITABLE_DOCUMENT_CATEGORIES as string[]).includes(c) || c in STAFF_DOCUMENT_CATEGORY_LABEL;
}

/** Save the details of one document. `version` is the one the window opened with. */
export async function updateStaffDocumentDetails(
  staffId: string,
  documentId: string,
  version: number,
  fields: DocumentDetailsFields
): Promise<DocumentActionResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const supabase = createClient();
  const { data: doc, error: readError } = await (supabase as any)
    .from("staff_documents")
    .select("id, category, original_filename, display_name, version")
    .eq("id", documentId)
    .eq("staff_id", staffId)
    .maybeSingle();
  if (readError) return { ok: false, error: friendly(readError.message) };
  if (!doc) return { ok: false, error: "That document couldn't be found. It may have been removed." };
  if (doc.version === undefined) return { ok: false, error: NEEDS_UPDATE };

  const admin = await isAuthorisedManagement();
  if (!admin && (doc.category === "contract" || fields.category === "contract")) {
    return { ok: false, error: "Only admin logins can change contracts or move a document into Contract." };
  }
  if (!validCategory(fields.category)) return { ok: false, error: "Choose a category from the list." };
  const named = buildDocumentName(fields.name, doc.original_filename);
  if (!named.ok) return { ok: false, error: named.error };
  for (const d of [fields.document_date, fields.expiry_date]) {
    if (d && !DATE.test(d)) return { ok: false, error: "Enter dates as day, month and year." };
  }
  if (fields.document_date && fields.expiry_date && fields.expiry_date < fields.document_date) {
    return { ok: false, error: "The expiry date is before the document date. Check the dates." };
  }
  const notes = fields.notes?.trim() ? fields.notes.trim() : null;
  if (notes && notes.length > 2000) return { ok: false, error: "Keep the notes under 2,000 characters." };

  // Keep "no new name" as null when the name is just the original file name.
  const display_name = named.name === doc.original_filename && !doc.display_name ? null : named.name;

  const { data: saved, error } = await (supabase as any)
    .from("staff_documents")
    .update({ display_name, category: fields.category, document_date: fields.document_date || null, expiry_date: fields.expiry_date || null, notes })
    .eq("id", documentId)
    .eq("staff_id", staffId)
    .eq("version", version)
    .select("id");
  if (error) return { ok: false, error: friendly(error.message) };
  if (!saved || saved.length === 0) return { ok: false, error: friendly("staff_document_changed_elsewhere") };

  revalidatePath(`/staff/${staffId}`);
  revalidatePath("/staff");
  return { ok: true };
}

/** Move several documents to one category. All of them or none. */
export async function setStaffDocumentsCategory(
  staffId: string,
  items: { id: string; version: number }[],
  category: string
): Promise<DocumentActionResult & { moved?: number }> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  if (!validCategory(category)) return { ok: false, error: "Choose a category from the list." };
  if (items.length === 0) return { ok: false, error: "Select at least one document." };
  if (items.length > 200) return { ok: false, error: "Select fewer than 200 documents at a time." };
  const supabase = createClient();
  // Every document must belong to this person.
  const { data: rows } = await supabase.from("staff_documents").select("id, category").eq("staff_id", staffId).in("id", items.map((i) => i.id));
  if ((rows ?? []).length !== items.length) return { ok: false, error: "Some of those documents couldn't be found. Refresh the page and try again." };
  const admin = await isAuthorisedManagement();
  if (!admin && (category === "contract" || ((rows ?? []) as { category: string }[]).some((r) => r.category === "contract"))) {
    return { ok: false, error: "Only admin logins can change contracts or move a document into Contract." };
  }
  const { data, error } = await (supabase as any).rpc("staff_documents_set_category", { p_items: items, p_category: category });
  if (error) return { ok: false, error: friendly(error.message) };
  revalidatePath(`/staff/${staffId}`);
  revalidatePath("/staff");
  return { ok: true, moved: Number(data ?? items.length) };
}

/** What moving these documents to `category` would change, said before saving. */
export async function staffDocumentChangeImpact(staffId: string, documentIds: string[], category: string): Promise<Impact[]> {
  if (await managementOnly()) return [];
  const supabase = createClient();
  const [{ data: staff }, { data: qual }, { data: docs }, vets, checks, linksRes] = await Promise.all([
    supabase.from("staff").select("contract_type").eq("id", staffId).maybeSingle(),
    supabase.from("staff_qualifications").select("qualification_status").eq("staff_id", staffId).maybeSingle(),
    supabase.from("staff_documents").select("id, category").eq("staff_id", staffId),
    policeVetOnFile().catch(() => null),
    safetyCheckOnFile().catch(() => null),
    (supabase as any).rpc("staff_document_links", { p_ids: documentIds }),
  ]);
  const all = (docs ?? []) as { id: string; category: string }[];
  const required = getRequiredStaffDocumentCategories(
    ((qual as { qualification_status?: string } | null)?.qualification_status ?? "not_qualified") as never,
    (staff as { contract_type?: string } | null)?.contract_type as never
  ) as string[];
  const covered = [vets?.has(staffId) ? "police_vet" : null, checks?.has(staffId) ? "safety_check" : null].filter(Boolean) as string[];
  return categoryChangeImpact({
    moving: all.filter((d) => documentIds.includes(d.id)),
    to: category,
    all,
    required,
    coveredElsewhere: covered,
    links: (linksRes?.error ? [] : (linksRes?.data ?? [])) as { document_id: string; kind: LinkKind }[],
    label: (c) => STAFF_DOCUMENT_CATEGORY_LABEL[c as StaffDocumentCategory] ?? c,
  });
}

export type DocumentHistoryEntry = { at: string; who: string | null; action: "details_changed" | "removed"; lines: string[] };

/** The recorded changes to one document, newest first. */
export async function staffDocumentHistory(staffId: string, documentId: string): Promise<DocumentHistoryEntry[] | null> {
  if (await managementOnly()) return null;
  const supabase = createClient();
  const { data, error } = await (supabase as any)
    .from("staff_document_events")
    .select("at, actor, action, changes")
    .eq("document_id", documentId)
    .eq("staff_id", staffId)
    .order("at", { ascending: false })
    .limit(50);
  if (error) return null;
  const actors = Array.from(new Set((data ?? []).map((e: any) => e.actor).filter(Boolean))) as string[];
  const { data: people } = actors.length ? await supabase.from("profiles").select("id, full_name").in("id", actors) : { data: [] as { id: string; full_name: string }[] };
  const name = new Map(((people ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name] as const));
  const label = (c: unknown) => STAFF_DOCUMENT_CATEGORY_LABEL[String(c) as StaffDocumentCategory] ?? String(c);
  const fmtDate = (d: unknown) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString("en-NZ", { day: "numeric", month: "short", year: "numeric" }) : "none");
  return (data ?? []).map((e: any) => {
    const c = e.changes ?? {};
    const lines: string[] = [];
    if (e.action === "removed") lines.push("Removed");
    if (c.name) lines.push(`Renamed from "${c.name.from}" to "${c.name.to}"`);
    if (c.category) lines.push(`Moved from ${label(c.category.from)} to ${label(c.category.to)}`);
    if (c.document_date) lines.push(`Document date ${fmtDate(c.document_date.from)} → ${fmtDate(c.document_date.to)}`);
    if (c.expiry_date) lines.push(`Expiry date ${fmtDate(c.expiry_date.from)} → ${fmtDate(c.expiry_date.to)}`);
    if (c.notes) lines.push(c.notes.to ? "Notes changed" : "Notes removed");
    return { at: e.at, who: e.actor ? name.get(e.actor) ?? null : null, action: e.action, lines };
  });
}
