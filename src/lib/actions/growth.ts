"use server";

import { revalidatePath } from "next/cache";
import { randomUUID } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { getGrowthViewer, getGrowthPeople, getReviews, growthMissing, GROWTH_SETUP_MESSAGE, type GrowthViewer } from "@/lib/data/growth";
import {
  GROWTH_BUCKET,
  MAX_FILE_BYTES,
  FILE_TYPES,
  STRANDS,
  isCapability,
  isHttpsUrl,
  isWorkType,
  sniffFileType,
} from "@/lib/growth/constants";
import { buildStatementPdf } from "@/lib/growth/statement-pdf";
import { nzTodayDateString } from "@/lib/utils";

// Professional growth (0156): every change. Each one checks who is signed
// in and what they're allowed to do here, then asks the database, which
// enforces the same rules again (row-level security and its functions).
// No text a person wrote is ever logged.

type Fail = { ok: false; error: string; conflict?: boolean; setup?: boolean };
const db = (c: ReturnType<typeof createClient>) => c as any;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// Login ids are uuids in the database (which checks the type); kept loose here so a malformed id is simply refused there.
const PID = /^[0-9a-z][0-9a-z-]{0,63}$/i;
const fail = (error: string, extra: Partial<Fail> = {}): Fail => ({ ok: false, error, ...extra });

function friendly(error: { code?: string; message?: string } | null | undefined, fallback: string): Fail {
  if (!error) return fail(fallback);
  if (growthMissing(error)) return fail(GROWTH_SETUP_MESSAGE, { setup: true });
  if (error.code === "40001") return fail(error.message ?? "This changed since you opened it.", { conflict: true });
  if (error.code === "42501" || /row-level security/i.test(error.message ?? "")) return fail("You don't have access to do that. Ask an admin to check your professional growth access.");
  // Our own messages (raised with 22023) are written for people.
  if (error.code === "22023" && error.message) return fail(error.message);
  if (/growth_entries_has_something/.test(error.message ?? "")) return fail("Add a note, a file or a link — any one is enough.");
  if (/check constraint/i.test(error.message ?? "")) return fail("Something in the form isn't valid. Check the dates, link and lengths.");
  return fail(fallback);
}

async function viewerOrFail(): Promise<GrowthViewer | Fail> {
  const v = await getGrowthViewer();
  if (!v) return fail("Please sign in again.");
  if (!v.ready) return fail(GROWTH_SETUP_MESSAGE, { setup: true });
  return v;
}
const isFail = (x: unknown): x is Fail => Boolean(x && typeof x === "object" && (x as Fail).ok === false);

function refresh(staffId?: string | null) {
  try {
    if (staffId) revalidatePath(`/staff/${staffId}`);
    revalidatePath("/my/growth");
    revalidatePath("/my/coaching");
    revalidatePath("/calendar");
  } catch {
    // Outside a request (tests): nothing to refresh.
  }
}

const trimOrNull = (v: unknown, max: number) => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\r\n/g, "\n").trim();
  return t ? t.slice(0, max) : null;
};

// ---------------------------------------------------------------------------
// Files

export type UploadedFile = { path: string; name: string; type: "pdf" | "docx"; size: number };

/** A PDF or Word (.docx) file, checked by its contents, into your own private folder. */
export async function uploadGrowthFile(form: FormData): Promise<{ ok: true; file: UploadedFile } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  const file = form.get("file");
  if (!file || typeof file === "string" || typeof (file as unknown as Blob).arrayBuffer !== "function") return fail("Choose a file.");
  const f = file as unknown as File;
  const name = String(f.name ?? "file").replace(/[\\/\u0000-\u001f]/g, " ").trim().slice(0, 200) || "file";
  if (!f.size) return fail("That file is empty.");
  if (f.size > MAX_FILE_BYTES) return fail("That file is bigger than 10 MB. Try a smaller copy, or add a secure link instead.");
  const bytes = new Uint8Array(await f.arrayBuffer());
  const type = sniffFileType(bytes, name);
  if (!type) return fail("Only PDF and Word (.docx) files can be added. Check the file is what its name says.");
  const path = `u/${v.profileId}/${randomUUID()}${FILE_TYPES[type].ext}`;
  const { error } = await createClient().storage.from(GROWTH_BUCKET).upload(path, bytes, { contentType: FILE_TYPES[type].mime, upsert: false });
  if (error) return fail("The file couldn't be uploaded. Your other details are still here — try again.");
  return { ok: true, file: { path, name, type, size: f.size } };
}

/** Remove an upload you chose not to keep (only if nothing uses it). */
export async function discardGrowthUpload(path: string): Promise<void> {
  const v = await getGrowthViewer();
  if (!v || !path.startsWith(`u/${v.profileId}/`)) return;
  await createClient().storage.from(GROWTH_BUCKET).remove([path]);
}

/** A 60-second link to a file the database agrees you can read. */
export async function openGrowthFile(path: string): Promise<{ ok: true; url: string } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  if (typeof path !== "string" || !/^(u|r)\/[0-9a-z-]+\/[0-9a-z-]+(\.pdf|\.docx|\/v\d+\.pdf)$/i.test(path)) return fail("That file isn't available.");
  const { data, error } = await createClient().storage.from(GROWTH_BUCKET).createSignedUrl(path, 60);
  if (error || !data?.signedUrl) return fail("That file isn't available to you.");
  return { ok: true, url: data.signedUrl };
}

// ---------------------------------------------------------------------------
// Work

export type WorkInput = {
  id?: string | null;
  clientKey: string;
  cycleId: string;
  kind: "note" | "file" | "link" | "reference";
  workType: string;
  title: string;
  workDate: string;
  tried?: string | null;
  tamariki?: string | null;
  nextTry?: string | null;
  contribution?: string | null;
  linkUrl?: string | null;
  file?: UploadedFile | null;
  goalId?: string | null;
  strands?: string[];
  standards?: number[];
  provider?: string | null;
  hours?: number | null;
  attendance?: string | null;
  sourceKind?: string | null;
  sourceId?: string | null;
  sourceLabel?: string | null;
  expectedVersion?: number | null;
};

function checkWork(input: WorkInput, me: string): string | Record<string, unknown> {
  if (!UUID.test(input.cycleId ?? "")) return "Choose a growth cycle.";
  if (!isWorkType(input.workType)) return "Choose a type of work.";
  const title = trimOrNull(input.title, 200);
  if (!title) return "Give the work a short title.";
  if (!DATE.test(input.workDate ?? "")) return "Choose the date the work happened.";
  const today = nzTodayDateString();
  if (input.workDate < "2000-01-01" || input.workDate > `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`) return "Choose a date for the work that isn't more than a year away.";
  const link = trimOrNull(input.linkUrl, 2000);
  if (link && !isHttpsUrl(link)) return "Links must start with https:// and be a full web address.";
  const file = input.file ?? null;
  // Only a file you uploaded yourself (your own private folder), checked again by storage and the database.
  if (file && (!file.path.startsWith(`u/${me}/`) || !/^u\/[0-9a-z-]{1,64}\/[0-9a-f-]{36}\.(pdf|docx)$/i.test(file.path) || !(file.type in FILE_TYPES) || file.size <= 0 || file.size > MAX_FILE_BYTES)) return "That file can't be used. Choose it again.";
  const tried = trimOrNull(input.tried, 6000);
  const source = trimOrNull(input.sourceId, 200);
  if (!tried && !link && !file && !source) return "Add a note, a file or a link — any one is enough.";
  const strands = (input.strands ?? []).filter((s) => STRANDS.some((x) => x.key === s));
  const standards = (input.standards ?? []).filter((n) => Number.isInteger(n) && n >= 1 && n <= 8);
  const hours = input.hours === null || input.hours === undefined || input.hours === ("" as any) ? null : Number(input.hours);
  if (hours !== null && (!Number.isFinite(hours) || hours <= 0 || hours > 200)) return "Hours should be between 0 and 200.";
  if (input.attendance && !["booked", "attended", "did_not_attend"].includes(input.attendance)) return "Choose whether it was booked or attended.";
  if (input.sourceKind && !["learning_story", "first_aid_booking", "qualification", "growth_entry", "checkin", "secure_reference"].includes(input.sourceKind)) return "That kind of reference isn't supported.";
  if (input.goalId && !UUID.test(input.goalId)) return "Choose a goal from this cycle.";
  return {
    cycle_id: input.cycleId,
    kind: file ? "file" : link && !tried && !source ? "link" : source && !tried && !file && !link ? "reference" : input.kind === "file" && !file ? "note" : input.kind,
    work_type: input.workType,
    title,
    work_date: input.workDate,
    tried,
    tamariki: trimOrNull(input.tamariki, 6000),
    next_try: trimOrNull(input.nextTry, 6000),
    contribution: trimOrNull(input.contribution, 4000),
    link_url: link,
    file_path: file?.path ?? null,
    file_name: file?.name ?? null,
    file_type: file?.type ?? null,
    file_size: file?.size ?? null,
    goal_id: input.goalId || null,
    strands,
    standards,
    provider: trimOrNull(input.provider, 200),
    hours,
    attendance: input.attendance || null,
    source_kind: source ? input.sourceKind || "secure_reference" : null,
    source_id: source,
    source_label: trimOrNull(input.sourceLabel, 200),
  };
}

/** Save a piece of work: a new private draft, or a change to your own. */
export async function saveWork(input: WorkInput): Promise<{ ok: true; id: string; version: number; staffId: string; status: "draft" | "shared"; sharedVersion: number } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  const row = checkWork(input, v.profileId);
  if (typeof row === "string") return fail(row);
  const supabase = createClient();
  if (input.id) {
    if (!UUID.test(input.id)) return fail("That work wasn't found.");
    const { cycle_id: _c, ...changes } = row as Record<string, unknown>;
    let q = db(supabase).from("growth_entries").update(changes).eq("id", input.id).eq("author_id", v.profileId);
    if (input.expectedVersion) q = q.eq("version", input.expectedVersion);
    const { data, error } = await q.select("id, version, staff_id, status, shared_version");
    if (error) return friendly(error, "Your changes couldn't be saved. They're still here — try again.");
    if (!data?.length) {
      const { data: now } = await db(supabase).from("growth_entries").select("version").eq("id", input.id).maybeSingle();
      if (now) return fail("This work was changed somewhere else since you opened it. Copy anything you need, then reload to see the latest.", { conflict: true });
      return fail("Only the person who wrote this can change it.");
    }
    refresh(data[0].staff_id);
    return { ok: true, id: data[0].id, version: data[0].version, staffId: data[0].staff_id, status: data[0].status, sharedVersion: data[0].shared_version };
  }
  if (!UUID.test(input.clientKey ?? "")) return fail("Please reload the page and try again.");
  const { data, error } = await db(supabase)
    .from("growth_entries")
    .insert({ ...row, author_id: v.profileId, client_key: input.clientKey })
    .select("id, version, staff_id, status, shared_version")
    .single();
  if (error) {
    // A retry after a lost answer: the first save worked, so use it.
    if (/duplicate key|23505/.test(`${error.code} ${error.message}`)) {
      const { data: was } = await db(supabase).from("growth_entries").select("id, version, staff_id, status, shared_version").eq("client_key", input.clientKey).eq("author_id", v.profileId).maybeSingle();
      if (was) return { ok: true, id: was.id, version: was.version, staffId: was.staff_id, status: was.status, sharedVersion: was.shared_version };
    }
    return friendly(error, "The work couldn't be saved. Everything you entered is still here — try again.");
  }
  refresh(data.staff_id);
  return { ok: true, id: data.id, version: data.version, staffId: data.staff_id, status: data.status, sharedVersion: data.shared_version };
}

/** Share the version you're looking at with exactly these people. */
export async function shareWork(entryId: string, expectedVersion: number, people: string[], subject: boolean): Promise<{ ok: true; version: number } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  if (!UUID.test(entryId) || !Number.isInteger(expectedVersion)) return fail("That work wasn't found.");
  const list = [...new Set((people ?? []).filter((p) => PID.test(p) && p !== v.profileId))];
  const { data, error } = await db(createClient()).rpc("growth_share", { p_entry: entryId, p_expected_version: expectedVersion, p_people: list, p_subject: Boolean(subject) });
  if (error) return friendly(error, "It couldn't be shared. Nothing has changed — try again.");
  refresh();
  return { ok: true, version: Number(data) };
}

/** Stop sharing with everyone (replies already written stay with their authors). */
export async function stopSharing(entryId: string): Promise<{ ok: true } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  const { error } = await db(createClient()).rpc("growth_unshare", { p_entry: entryId });
  if (error) return friendly(error, "Sharing couldn't be stopped. Try again.");
  refresh();
  return { ok: true };
}

/** Archive or restore your own work while its cycle is open. Nothing is deleted. */
export async function setWorkArchived(entryId: string, archived: boolean): Promise<{ ok: true } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  const { data, error } = await db(createClient()).from("growth_entries").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", entryId).eq("author_id", v.profileId).select("staff_id");
  if (error) return friendly(error, "That couldn't be changed. Try again.");
  if (!data?.length) return fail("Only the person who added this can archive it.");
  refresh(data[0].staff_id);
  return { ok: true };
}

/** Remember an accepted or rejected suggestion so it isn't offered again. */
export async function decideSuggestion(entryId: string, suggestion: string, decision: "accepted" | "rejected"): Promise<{ ok: true } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  if (!UUID.test(entryId) || !/^(strand|standard|goal):[a-z0-9_-]{1,60}$/.test(suggestion) || !["accepted", "rejected"].includes(decision)) return fail("That suggestion isn't valid.");
  const { error } = await db(createClient()).from("growth_suggestion_decisions").upsert({ entry_id: entryId, suggestion, decision, decided_by: v.profileId, decided_at: new Date().toISOString() }, { onConflict: "entry_id,suggestion" });
  if (error) return friendly(error, "That couldn't be saved.");
  return { ok: true };
}

export async function getSuggestionDecisions(entryId: string): Promise<string[]> {
  if (!UUID.test(entryId)) return [];
  const { data } = await db(createClient()).from("growth_suggestion_decisions").select("suggestion").eq("entry_id", entryId);
  return ((data ?? []) as Array<{ suggestion: string }>).map((d) => d.suggestion);
}

// ---------------------------------------------------------------------------
// Thread

export async function addReply(entryId: string, kind: "reply" | "feedback" | "follow_up", body: string, clientKey: string, link?: string | null): Promise<{ ok: true } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  const text = trimOrNull(body, 4000);
  if (!text) return fail("Write something first.");
  if (!["reply", "feedback", "follow_up"].includes(kind)) return fail("That kind of reply isn't supported.");
  const url = trimOrNull(link, 2000);
  if (url && !isHttpsUrl(url)) return fail("Links must start with https:// and be a full web address.");
  if (!UUID.test(clientKey ?? "")) return fail("Please reload the page and try again.");
  const { error } = await db(createClient()).from("growth_replies").insert({ entry_id: entryId, author_id: v.profileId, kind, body: text, link_url: url, client_key: clientKey });
  if (error && !/duplicate key|23505/.test(`${error.code} ${error.message}`)) return friendly(error, "Your reply couldn't be added. It's still here — try again.");
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Check-ins

export type CheckinInput = {
  id?: string | null;
  clientKey?: string;
  staffId: string;
  cycleId: string;
  withProfileId: string;
  kind?: "checkin" | "mentoring";
  scheduledOn: string;
  scheduledTime?: string | null;
  purpose?: string | null;
  nextStep?: string | null;
  nextStepOwner?: string | null;
  nextStepDue?: string | null;
  status?: "proposed" | "agreed" | "completed" | "cancelled";
  entryId?: string | null;
  expectedVersion?: number | null;
};

export async function saveCheckin(input: CheckinInput): Promise<{ ok: true; id: string; version: number } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  if (!UUID.test(input.staffId ?? "") || !UUID.test(input.cycleId ?? "") || !PID.test(input.withProfileId ?? "")) return fail("Choose who the check-in is with.");
  if (!DATE.test(input.scheduledOn ?? "")) return fail("Choose a date for the check-in.");
  if (input.scheduledTime && !/^\d{2}:\d{2}(:\d{2})?$/.test(input.scheduledTime)) return fail("Choose a time, or leave it blank.");
  if (input.nextStepDue && !DATE.test(input.nextStepDue)) return fail("Choose a date for the next step, or leave it blank.");
  const status = input.status ?? "agreed";
  if (!["proposed", "agreed", "completed", "cancelled"].includes(status)) return fail("Choose a status.");
  const row = {
    scheduled_on: input.scheduledOn,
    scheduled_time: input.scheduledTime || null,
    purpose: trimOrNull(input.purpose, 500),
    next_step: trimOrNull(input.nextStep, 1000),
    next_step_owner: input.nextStepOwner && ["teacher", "lead", "both"].includes(input.nextStepOwner) ? input.nextStepOwner : null,
    next_step_due: input.nextStepDue || null,
    status,
    entry_id: input.entryId && UUID.test(input.entryId) ? input.entryId : null,
  };
  const supabase = createClient();
  if (input.id) {
    let q = db(supabase).from("growth_checkins").update(row).eq("id", input.id);
    if (input.expectedVersion) q = q.eq("version", input.expectedVersion);
    const { data, error } = await q.select("id, version");
    if (error) return friendly(error, "The check-in couldn't be changed. Try again.");
    if (!data?.length) return fail("This check-in was changed somewhere else. Reload to see the latest.", { conflict: true });
    refresh(input.staffId);
    return { ok: true, id: data[0].id, version: data[0].version };
  }
  const people = await getGrowthPeople(input.staffId);
  const other = people.find((p) => p.profileId === input.withProfileId);
  if (!other || other.subject || other.capabilities.length === 0) return fail("Plan check-ins with someone assigned to this staff member.");
  const { data, error } = await db(supabase)
    .from("growth_checkins")
    .insert({ ...row, staff_id: input.staffId, cycle_id: input.cycleId, with_profile_id: input.withProfileId, kind: input.kind === "mentoring" ? "mentoring" : "checkin", created_by: v.profileId, client_key: UUID.test(input.clientKey ?? "") ? input.clientKey : null })
    .select("id, version")
    .single();
  if (error) {
    if (/duplicate key|23505/.test(`${error.code} ${error.message}`) && input.clientKey) {
      const { data: was } = await db(supabase).from("growth_checkins").select("id, version").eq("client_key", input.clientKey).maybeSingle();
      if (was) return { ok: true, id: was.id, version: was.version };
    }
    return friendly(error, "The check-in couldn't be planned. Try again.");
  }
  refresh(input.staffId);
  return { ok: true, id: data.id, version: data.version };
}

// ---------------------------------------------------------------------------
// Agreed focus (management, on the staff profile)

export async function setAgreedFocus(staffId: string, cycleId: string, goalId: string | null): Promise<{ ok: true } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  if (!v.isManagement) return fail("Only management can change the agreed focus.");
  const supabase = createClient();
  const clear = await db(supabase).from("staff_growth_goals").update({ is_focus: false }).eq("cycle_id", cycleId).eq("is_focus", true);
  if (clear.error) return friendly(clear.error, "The focus couldn't be changed.");
  if (goalId) {
    const { error } = await db(supabase).from("staff_growth_goals").update({ is_focus: true }).eq("id", goalId).eq("cycle_id", cycleId);
    if (error) return friendly(error, "The focus couldn't be changed.");
  }
  refresh(staffId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Annual review (stage 4)

type ReviewFields = {
  certificateType?: string | null;
  participation?: string | null;
  changesText?: string | null;
  judgement?: string | null;
  teReoProgress?: string | null;
  nextSteps?: string | null;
  supportPlan?: string | null;
  followUpOn?: string | null;
  eligibilityConfirmed?: boolean;
};

function reviewRow(f: ReviewFields) {
  const pick = (val: unknown, allowed: string[]) => (typeof val === "string" && allowed.includes(val) ? val : null);
  return {
    certificate_type: pick(f.certificateType, ["tuturu", "pumau", "tomua"]),
    participation: pick(f.participation, ["participated", "partly", "did_not"]),
    changes_text: trimOrNull(f.changesText, 6000),
    judgement: pick(f.judgement, ["meets", "meets_with_support", "unresolved", "not_applicable"]),
    te_reo_progress: trimOrNull(f.teReoProgress, 4000),
    next_steps: trimOrNull(f.nextSteps, 4000),
    support_plan: trimOrNull(f.supportPlan, 4000),
    follow_up_on: f.followUpOn && DATE.test(f.followUpOn) ? f.followUpOn : null,
    eligibility_confirmed: Boolean(f.eligibilityConfirmed),
  };
}

export async function startReview(staffId: string, cycleId: string): Promise<{ ok: true; id: string } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  if (v.staffId === staffId) return fail("Nobody can review their own cycle.");
  const { data, error } = await db(createClient()).from("growth_reviews").insert({ staff_id: staffId, cycle_id: cycleId, reviewer_id: v.profileId }).select("id").single();
  if (error) {
    if (/growth_reviews_one_draft|duplicate key/.test(error.message ?? "")) {
      const { data: was } = await db(createClient()).from("growth_reviews").select("id").eq("cycle_id", cycleId).eq("status", "draft").maybeSingle();
      if (was) return { ok: true, id: was.id };
    }
    return friendly(error, "The review couldn't be started.");
  }
  refresh(staffId);
  return { ok: true, id: data.id };
}

export async function saveReview(reviewId: string, expected: number, fields: ReviewFields): Promise<{ ok: true; editVersion: number } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  const { data, error } = await db(createClient()).from("growth_reviews").update(reviewRow(fields)).eq("id", reviewId).eq("edit_version", expected).eq("status", "draft").select("edit_version, staff_id");
  if (error) return friendly(error, "The statement couldn't be saved. It's still here — try again.");
  if (!data?.length) return fail("This statement was changed somewhere else, or has been issued. Reload to see the latest.", { conflict: true });
  refresh(data[0].staff_id);
  return { ok: true, editVersion: data[0].edit_version };
}

/** Choose exactly which shared work is part of the review. */
export async function setReviewItems(reviewId: string, versionIds: string[]): Promise<{ ok: true } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  const ids = [...new Set(versionIds.filter((x) => UUID.test(x)))];
  const supabase = createClient();
  const { data: cur, error } = await db(supabase).from("growth_review_items").select("entry_version_id").eq("review_id", reviewId);
  if (error) return friendly(error, "The selection couldn't be changed.");
  const have = new Set(((cur ?? []) as Array<{ entry_version_id: string }>).map((r) => r.entry_version_id));
  const remove = [...have].filter((x) => !ids.includes(x));
  const add = ids.filter((x) => !have.has(x));
  if (remove.length) {
    const r = await db(supabase).from("growth_review_items").delete().eq("review_id", reviewId).in("entry_version_id", remove);
    if (r.error) return friendly(r.error, "The selection couldn't be changed.");
  }
  if (add.length) {
    const r = await db(supabase).from("growth_review_items").insert(add.map((id) => ({ review_id: reviewId, entry_version_id: id, title: "-", work_type: "other", work_date: "2000-01-01" })));
    if (r.error) return friendly(r.error, "Only work shared with you can be selected for review.");
  }
  refresh();
  return { ok: true };
}

/** Lock the statement, make its PDF and give the staff member their copy. */
export async function issueReview(reviewId: string, expected: number): Promise<{ ok: true } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  const supabase = createClient();
  const { data: r, error } = await db(supabase).from("growth_reviews").select("*").eq("id", reviewId).maybeSingle();
  if (error || !r) return friendly(error, "That statement wasn't found.");
  if (r.status !== "draft") return fail("This statement has already been issued.");
  if (r.edit_version !== expected) return fail("This statement changed since you opened it. Check it again before issuing.", { conflict: true });
  if (v.staffId === r.staff_id) return fail("Nobody can review their own cycle.");
  // Check the decisions here too, so the PDF is never made for something that will be refused.
  if (!r.participation) return fail("Choose whether they took part in the agreed cycle.");
  if (!r.judgement) return fail("Choose a professional judgement.");
  if (r.judgement === "unresolved" && (!r.support_plan || !r.follow_up_on)) return fail("Add the support that will be given and a review date.");
  if (!r.eligibility_confirmed) return fail("Confirm your eligibility and that you have no conflict before issuing.");
  const [{ reviews, items }, people, staffRes, cycles] = await Promise.all([
    getReviews(r.staff_id),
    getGrowthPeople(r.staff_id),
    supabase.from("staff_directory" as any).select("full_name, room_id").eq("id", r.staff_id).maybeSingle(),
    db(supabase).rpc("growth_cycle_summaries", { p_staff: r.staff_id }),
  ]);
  const prev = r.supersedes_id ? reviews.find((x) => x.id === r.supersedes_id) ?? null : null;
  const roomRes = (staffRes.data as any)?.room_id ? await supabase.from("roster_rooms").select("name").eq("id", (staffRes.data as any).room_id).maybeSingle() : { data: null };
  const issuedOn = nzTodayDateString();
  const pdf = buildStatementPdf({
    centreName: "Beach Kids Waihī",
    staffName: (staffRes.data as any)?.full_name ?? "Staff member",
    roomName: (roomRes.data as any)?.name ?? null,
    cycleTitle: ((cycles.data ?? []) as any[]).find((c) => c.id === r.cycle_id)?.title ?? "Growth cycle",
    reviewerName: people.find((p) => p.profileId === r.reviewer_id)?.name ?? v.name,
    review: r,
    items: items.filter((i) => i.review_id === r.id),
    issuedOn,
    previous: prev ? { version: prev.statement_version, issuedOn: prev.issued_on } : null,
  });
  const path = `r/${r.id}/v${r.statement_version}.pdf`;
  await supabase.storage.from(GROWTH_BUCKET).remove([path]);
  const up = await supabase.storage.from(GROWTH_BUCKET).upload(path, pdf, { contentType: "application/pdf", upsert: false });
  if (up.error) return fail("The statement PDF couldn't be saved, so nothing was issued. Try again.");
  const { error: issueErr } = await db(supabase).rpc("growth_issue_review", { p_review: r.id, p_expected: expected, p_pdf_path: path, p_issued_on: issuedOn });
  if (issueErr) {
    await supabase.storage.from(GROWTH_BUCKET).remove([path]);
    return friendly(issueErr, "The statement couldn't be issued. Nothing has been sent — try again.");
  }
  refresh(r.staff_id);
  return { ok: true };
}

/** A dated correction: a new version linked to the issued one, which stays as it was. */
export async function correctReview(reviewId: string, reason: string): Promise<{ ok: true; id: string } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  const why = trimOrNull(reason, 1000);
  if (!why) return fail("Say what the correction is for.");
  const supabase = createClient();
  const { data: r } = await db(supabase).from("growth_reviews").select("*").eq("id", reviewId).maybeSingle();
  if (!r || r.status !== "issued") return fail("Only an issued statement can be corrected.");
  const copy = { cycle_id: r.cycle_id, staff_id: r.staff_id, reviewer_id: v.profileId, supersedes_id: r.id, correction_reason: why, certificate_type: r.certificate_type, participation: r.participation, changes_text: r.changes_text, judgement: r.judgement, te_reo_progress: r.te_reo_progress, next_steps: r.next_steps, support_plan: r.support_plan, follow_up_on: r.follow_up_on };
  const { data, error } = await db(supabase).from("growth_reviews").insert(copy).select("id").single();
  if (error) return friendly(error, "The correction couldn't be started.");
  const { data: was } = await db(supabase).from("growth_review_items").select("entry_version_id").eq("review_id", r.id);
  const ids = ((was ?? []) as Array<{ entry_version_id: string }>).map((x) => x.entry_version_id);
  if (ids.length) await setReviewItems(data.id, ids);
  refresh(r.staff_id);
  return { ok: true, id: data.id };
}

/** The staff member confirms they received their statement (agreeing is separate). */
export async function acknowledgeReview(reviewId: string, response: string | null): Promise<{ ok: true } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  const { error } = await db(createClient()).from("growth_review_acks").insert({ review_id: reviewId, profile_id: v.profileId, response: trimOrNull(response, 4000) });
  if (error && !/duplicate key|23505/.test(`${error.code} ${error.message}`)) return friendly(error, "That couldn't be saved. Try again.");
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Settings → Users & access (admin)

export async function grantGrowthAccess(profileId: string, staffIds: string[], capabilities: string[]): Promise<{ ok: true; added: number } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  if (!v.isAdmin) return fail("Only an admin can change professional growth access.");
  if (!PID.test(profileId)) return fail("Choose a login.");
  const staff = [...new Set(staffIds.filter((s) => UUID.test(s)))];
  const caps = [...new Set(capabilities.filter(isCapability))];
  if (!staff.length) return fail("Choose at least one staff member.");
  if (!caps.length) return fail("Choose what they can do.");
  const supabase = createClient();
  const { data: p } = await supabase.from("profiles").select("id, active, role, staff_id").eq("id", profileId).maybeSingle();
  if (!p || (p as any).active === false || (p as any).role === "whanau") return fail("Choose an active staff login.");
  if (staff.includes((p as any).staff_id)) return fail("Someone can't be given access to their own professional growth.");
  const { data: existing } = await db(supabase).from("growth_assignments").select("staff_id, capability").eq("profile_id", profileId).is("ended_at", null);
  const have = new Set(((existing ?? []) as any[]).map((e) => `${e.staff_id}:${e.capability}`));
  const rows = staff.flatMap((s) => caps.filter((c) => !have.has(`${s}:${c}`)).map((c) => ({ profile_id: profileId, staff_id: s, capability: c, granted_by: v.profileId })));
  if (!rows.length) return { ok: true, added: 0 };
  const { error } = await db(supabase).from("growth_assignments").insert(rows);
  if (error) return friendly(error, "Access couldn't be given. Try again.");
  try { revalidatePath("/settings"); } catch { /* */ }
  return { ok: true, added: rows.length };
}

export async function endGrowthAccess(grantId: string): Promise<{ ok: true } | Fail> {
  const v = await viewerOrFail();
  if (isFail(v)) return v;
  if (!v.isAdmin) return fail("Only an admin can change professional growth access.");
  const { data, error } = await db(createClient()).from("growth_assignments").update({ ended_at: new Date().toISOString(), ended_by: v.profileId }).eq("id", grantId).is("ended_at", null).select("id");
  if (error) return friendly(error, "Access couldn't be ended. Try again.");
  if (!data?.length) return fail("That access had already ended.");
  try { revalidatePath("/settings"); } catch { /* */ }
  return { ok: true };
}
