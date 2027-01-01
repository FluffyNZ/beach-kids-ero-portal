import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getProfilesMap } from "./profiles";
import type { PolicyItem, PolicyVersion, PolicyWithVersions } from "@/lib/types";
import type { PolicyRow, PolicyVersionView } from "@/lib/policies/status";

const BUCKET = process.env.NEXT_PUBLIC_POLICIES_BUCKET || "policies";
const SIGNED_URL_TTL_SECONDS = 60 * 5; // 5 minutes — short-lived, minted on demand

type VersionRow = {
  id: string;
  policy_id: string;
  version_number: number;
  storage_path: string;
  original_filename: string;
  mime_type: string | null;
  file_size_bytes: number | null;
  change_summary: string | null;
  status: "draft" | "approved";
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  created_by: string | null;
};

function mapVersion(v: VersionRow, profiles: Map<string, { id: string; full_name: string }>): PolicyVersion {
  return {
    id: v.id,
    policy_id: v.policy_id,
    version_number: v.version_number,
    storage_path: v.storage_path,
    original_filename: v.original_filename,
    mime_type: v.mime_type,
    file_size_bytes: v.file_size_bytes,
    change_summary: v.change_summary,
    status: v.status,
    approved_by_name: v.approved_by ? profiles.get(v.approved_by)?.full_name ?? null : null,
    approved_at: v.approved_at,
    created_at: v.created_at,
    created_by_name: v.created_by ? profiles.get(v.created_by)?.full_name ?? null : null,
  };
}

export async function getPolicyList(options?: {
  search?: string;
  category?: string;
}): Promise<PolicyItem[]> {
  const supabase = createClient();

  let query = supabase
    .from("policies")
    .select("*")
    .eq("status", "active")
    .order("title", { ascending: true });

  if (options?.category) {
    query = query.eq("category", options.category);
  }
  if (options?.search && options.search.trim().length > 0) {
    const term = options.search.trim();
    query = query.or(`title.ilike.%${term}%,category.ilike.%${term}%,description.ilike.%${term}%`);
  }

  const { data: rows } = await query;
  if (!rows || rows.length === 0) return [];

  const profiles = await getProfilesMap();
  const policyIds = rows.map((r) => r.id);

  const { data: versions } = await supabase
    .from("policy_versions")
    .select("*")
    .in("policy_id", policyIds);

  const versionsByPolicy = new Map<string, VersionRow[]>();
  (versions ?? []).forEach((v) => {
    const bucket = versionsByPolicy.get(v.policy_id) ?? [];
    bucket.push(v as VersionRow);
    versionsByPolicy.set(v.policy_id, bucket);
  });

  return rows.map((r) => {
    const versionRows = (versionsByPolicy.get(r.id) ?? []).sort((a, b) => b.version_number - a.version_number);
    const current = versionRows.find((v) => v.id === r.current_version_id) ?? null;
    return {
      id: r.id,
      title: r.title,
      category: r.category,
      description: r.description,
      status: r.status,
      review_cycle: r.review_cycle,
      next_review_date: r.next_review_date,
      created_at: r.created_at,
      updated_at: r.updated_at,
      current_version: current ? mapVersion(current, profiles) : null,
      version_count: versionRows.length,
    };
  });
}

export async function getPolicyById(id: string): Promise<PolicyWithVersions | null> {
  const supabase = createClient();
  const { data: row } = await supabase.from("policies").select("*").eq("id", id).maybeSingle();
  if (!row) return null;

  const profiles = await getProfilesMap();
  const { data: versions } = await supabase
    .from("policy_versions")
    .select("*")
    .eq("policy_id", id)
    .order("version_number", { ascending: false });

  const mappedVersions = (versions ?? []).map((v) => mapVersion(v as VersionRow, profiles));
  const current = mappedVersions.find((v) => v.id === row.current_version_id) ?? null;

  return {
    id: row.id,
    title: row.title,
    category: row.category,
    description: row.description,
    status: row.status,
    review_cycle: row.review_cycle,
    next_review_date: row.next_review_date,
    created_at: row.created_at,
    updated_at: row.updated_at,
    current_version: current,
    version_count: mappedVersions.length,
    versions: mappedVersions,
  };
}

export async function getSignedPolicyUrl(
  storagePath: string,
  options?: { download?: boolean | string }
): Promise<string | null> {
  const supabase = createClient();
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS, options);
  if (error) return null;
  return data.signedUrl;
}

// ---------------------------------------------------------------------------
// Register and policy page (redesign)
// ---------------------------------------------------------------------------
// Owner, last review and review records come from migration 0069. Until it
// has been run, `reviewsReady` is false: the page still works, shows those
// as not recorded, and hides the actions that would need them.


function toView(v: VersionRow, profiles: Map<string, { id: string; full_name: string }>): PolicyVersionView {
  return {
    id: v.id,
    versionNumber: v.version_number,
    originalFilename: v.original_filename,
    mimeType: v.mime_type,
    fileSizeBytes: v.file_size_bytes,
    changeSummary: v.change_summary,
    status: v.status,
    approvedAt: v.approved_at,
    approvedByName: v.approved_by ? profiles.get(v.approved_by)?.full_name ?? null : null,
    createdAt: v.created_at,
    createdByName: v.created_by ? profiles.get(v.created_by)?.full_name ?? null : null,
  };
}

function toRow(r: any, versions: VersionRow[], profiles: Map<string, { id: string; full_name: string }>): PolicyRow {
  const sorted = versions.slice().sort((a, b) => b.version_number - a.version_number);
  const approved = sorted.find((v) => v.id === r.current_version_id) ?? null;
  const pending = sorted.find((v) => v.status === "draft" && v.version_number > (approved?.version_number ?? 0)) ?? null;
  return {
    id: r.id,
    title: r.title,
    owner: r.owner?.trim() ? r.owner.trim() : null,
    category: r.category ?? null,
    description: r.description ?? null,
    archived: r.status === "archived",
    reviewCycle: r.review_cycle ?? null,
    nextReviewDate: r.next_review_date ?? null,
    lastReviewedAt: r.last_reviewed_at ?? null,
    approved: approved ? toView(approved, profiles) : null,
    pendingDraft: pending ? toView(pending, profiles) : null,
    versionCount: sorted.length,
  };
}

async function reviewsTableReady(): Promise<boolean> {
  const supabase = createClient();
  const { error } = await supabase.from("policy_reviews").select("id").limit(1);
  return !error;
}

export async function getPolicyRegister(): Promise<{ policies: PolicyRow[]; reviewsReady: boolean; error: string | null }> {
  const supabase = createClient();
  const [{ data: rows, error }, { data: versions }, profiles, reviewsReady] = await Promise.all([
    supabase.from("policies").select("*").order("title", { ascending: true }),
    supabase.from("policy_versions").select("*"),
    getProfilesMap(),
    reviewsTableReady(),
  ]);
  if (error) return { policies: [], reviewsReady, error: "Policies couldn’t be loaded. Refresh the page to try again." };
  const byPolicy = new Map<string, VersionRow[]>();
  (versions ?? []).forEach((v: any) => byPolicy.set(v.policy_id, [...(byPolicy.get(v.policy_id) ?? []), v as VersionRow]));
  const policies = (rows ?? [])
    .map((r: any) => toRow(r, byPolicy.get(r.id) ?? [], profiles))
    .sort((a: PolicyRow, b: PolicyRow) => a.title.localeCompare(b.title, "en-NZ", { sensitivity: "base" }));
  return { policies, reviewsReady, error: null };
}

export type PolicyReviewEntry = {
  id: string;
  reviewedOn: string;
  nextReviewDate: string | null;
  notes: string | null;
  reviewedByName: string | null;
  reviewedVersionNumber: number | null;
  createdAt: string;
};

export async function getPolicyDetail(id: string): Promise<{
  policy: PolicyRow;
  versions: PolicyVersionView[];
  reviews: PolicyReviewEntry[];
  reviewsReady: boolean;
  lastReviewedByName: string | null;
} | null> {
  const supabase = createClient();
  const { data: row } = await supabase.from("policies").select("*").eq("id", id).maybeSingle();
  if (!row) return null;
  const [{ data: versions }, profiles, reviewsRes] = await Promise.all([
    supabase.from("policy_versions").select("*").eq("policy_id", id).order("version_number", { ascending: false }),
    getProfilesMap(),
    supabase.from("policy_reviews").select("*").eq("policy_id", id).order("reviewed_on", { ascending: false }),
  ]);
  const versionRows = (versions ?? []) as VersionRow[];
  const numberById = new Map(versionRows.map((v) => [v.id, v.version_number] as [string, number]));
  const reviews: PolicyReviewEntry[] = (reviewsRes.data ?? [])
    .map((r: any) => ({
      id: r.id,
      reviewedOn: r.reviewed_on,
      nextReviewDate: r.next_review_date ?? null,
      notes: r.notes ?? null,
      reviewedByName: r.reviewed_by ? profiles.get(r.reviewed_by)?.full_name ?? null : null,
      reviewedVersionNumber: r.reviewed_version_id ? numberById.get(r.reviewed_version_id) ?? null : null,
      createdAt: r.created_at,
    }))
    .sort((a: PolicyReviewEntry, b: PolicyReviewEntry) => (a.reviewedOn === b.reviewedOn ? (a.createdAt < b.createdAt ? 1 : -1) : a.reviewedOn < b.reviewedOn ? 1 : -1));
  return {
    policy: toRow(row, versionRows, profiles),
    versions: versionRows.map((v) => toView(v, profiles)),
    reviews,
    reviewsReady: !reviewsRes.error,
    lastReviewedByName: (row as any).last_reviewed_by ? profiles.get((row as any).last_reviewed_by)?.full_name ?? null : null,
  };
}

// ---------------------------------------------------------------------------
// A version's file (policy reader, p214)
// ---------------------------------------------------------------------------

export type PolicyFileRecord = {
  versionId: string;
  policyId: string;
  versionNumber: number;
  storagePath: string;
  originalFilename: string;
  mimeType: string | null;
  fileSizeBytes: number | null;
};

/**
 * One version's file record, only when that version belongs to that policy.
 * Read with the signed-in person's own access, so the database's rules decide
 * whether they may see it at all. The storage path never leaves the server.
 */
export async function getPolicyFileRecord(policyId: string, versionId: string): Promise<PolicyFileRecord | null> {
  const supabase = createClient();
  const { data } = await supabase
    .from("policy_versions")
    .select("id, policy_id, version_number, storage_path, original_filename, mime_type, file_size_bytes")
    .eq("id", versionId)
    .eq("policy_id", policyId)
    .maybeSingle();
  const v = data as any;
  if (!v || v.policy_id !== policyId || v.id !== versionId || !v.storage_path) return null;
  return {
    versionId: v.id,
    policyId: v.policy_id,
    versionNumber: v.version_number,
    storagePath: v.storage_path,
    originalFilename: v.original_filename,
    mimeType: v.mime_type ?? null,
    fileSizeBytes: v.file_size_bytes ?? null,
  };
}

export async function downloadPolicyFile(storagePath: string): Promise<Blob | null> {
  const supabase = createClient();
  const { data, error } = await supabase.storage.from(BUCKET).download(storagePath);
  if (error || !data) return null;
  return data as Blob;
}
