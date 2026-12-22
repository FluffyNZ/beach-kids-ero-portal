import "server-only";
import * as React from "react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { accessRole } from "@/lib/access";
import { GROWTH_BUCKET, WORK_TYPE_LABEL, nameList } from "@/lib/growth/constants";
import { nzTodayDateString } from "@/lib/utils";

// Professional growth (0156): everything the staff profile, My growth,
// Supporting kaiako and the annual review read.
//
// Every read is made with the signed-in person's own access, and the
// database decides (0156's row-level security): an entry's working copy is
// only ever read by its author; everyone else reads the version that was
// shared with them, and only while they're in its audience (and, for named
// people, still assigned). The checks below repeat those rules so a page
// never offers something the database would refuse.

const perRequest: <F extends (...args: any[]) => any>(fn: F) => F = (React as any).cache ?? ((fn: any) => fn);
type Client = ReturnType<typeof createClient>;
const db = (c: Client) => c as any;

export function growthMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "42883" || error.code === "PGRST205" || error.code === "PGRST202" || /growth_|does not exist|schema cache|could not find the function/i.test(error.message ?? "") && /does not exist|schema cache|could not find/i.test(error.message ?? "");
}

export const GROWTH_SETUP_MESSAGE = "Professional growth needs a database update (0156) before work, check-ins and reviews can be saved. Everything else on this profile still works.";

// ---------------------------------------------------------------------------
// Who is looking

export type GrowthViewer = {
  profileId: string;
  name: string;
  role: "admin" | "manager" | "kaiako";
  isAdmin: boolean;
  isManagement: boolean;
  /** The current staff member this login belongs to, if linked. */
  staffId: string | null;
  /** false until 0156 has been run. */
  ready: boolean;
};

export type MyAssignment = { staffId: string; name: string; roomId: string | null; capability: string };

export const getGrowthViewer = perRequest(async function getGrowthViewer(): Promise<GrowthViewer | null> {
  const me = (await getCurrentProfile()) as { id: string; full_name: string; role?: string; active?: boolean; staff_id?: string | null } | null;
  if (!me || me.active === false) return null;
  const role = accessRole(me.role);
  const supabase = createClient();
  const probe = await db(supabase).rpc("growth_my_assignments");
  let staffId: string | null = null;
  if (me.staff_id) {
    const { data } = await supabase.from("staff_directory" as any).select("id, status").eq("id", me.staff_id).maybeSingle();
    staffId = (data as { status?: string } | null)?.status === "active" ? me.staff_id : null;
  }
  return { profileId: me.id, name: me.full_name, role, isAdmin: role === "admin", isManagement: role !== "kaiako", staffId, ready: !growthMissing(probe.error) };
});

export const getMyAssignments = perRequest(async function getMyAssignments(): Promise<MyAssignment[]> {
  const { data, error } = await db(createClient()).rpc("growth_my_assignments");
  if (error) return [];
  return ((data ?? []) as MyAssignment[]).filter((a) => a && a.staffId);
});

export function capabilitiesFor(assignments: MyAssignment[], staffId: string): Set<string> {
  return new Set(assignments.filter((a) => a.staffId === staffId).map((a) => a.capability));
}

// ---------------------------------------------------------------------------
// People and cycles

export type GrowthPerson = { profileId: string; name: string; title: string | null; subject: boolean; capabilities: string[] };

export async function getGrowthPeople(staffId: string): Promise<GrowthPerson[]> {
  const { data, error } = await db(createClient()).rpc("growth_people", { p_staff: staffId });
  if (error) return [];
  return ((data ?? []) as GrowthPerson[]).map((p) => ({ ...p, capabilities: p.capabilities ?? [] }));
}

export type CycleSummary = {
  id: string;
  title: string;
  start_date: string | null;
  review_date: string | null;
  status: "open" | "closed";
  created_at: string;
  goals: Array<{ id: string; description: string; is_complete: boolean; is_focus: boolean }>;
};

/** A staff member's cycles as they (or someone assigned) may see them: never the management reflections. */
export async function getCycleSummaries(staffId: string): Promise<CycleSummary[]> {
  const { data, error } = await db(createClient()).rpc("growth_cycle_summaries", { p_staff: staffId });
  if (error) return [];
  return (data ?? []) as CycleSummary[];
}

/** Lead with the newest open cycle; null when there is none. */
export function currentCycle<T extends { status: string; created_at?: string | null }>(cycles: T[]): T | null {
  const open = cycles.filter((c) => c.status === "open").sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
  return open[0] ?? null;
}

// ---------------------------------------------------------------------------
// Entries

export type EntryRow = {
  id: string;
  cycle_id: string;
  staff_id: string;
  author_id: string;
  kind: "note" | "file" | "link" | "reference";
  work_type: string;
  title: string;
  work_date: string;
  tried: string | null;
  tamariki: string | null;
  next_try: string | null;
  contribution: string | null;
  link_url: string | null;
  file_path: string | null;
  file_name: string | null;
  file_type: "pdf" | "docx" | null;
  file_size: number | null;
  goal_id: string | null;
  goal_text?: string | null;
  strands: string[];
  standards: number[];
  provider: string | null;
  hours: number | null;
  attendance: string | null;
  source_kind: string | null;
  source_id: string | null;
  source_label: string | null;
  status?: "draft" | "shared";
  archived_at?: string | null;
  version: number;
  shared_version?: number;
  created_at?: string;
  updated_at?: string;
  shared_at?: string;
  shared_by?: string;
};

export type EntryCard = {
  id: string;
  cycleId: string;
  staffId: string;
  title: string;
  workType: string;
  typeLabel: string;
  workDate: string;
  kind: EntryRow["kind"];
  authorId: string;
  authorName: string;
  mine: boolean;
  /** draft: only its author; shared: someone else can read the shared version. */
  status: "draft" | "shared";
  archived: boolean;
  audience: string;
  replies: number;
  fileType: string | null;
  createdAt: string;
  /** the working copy has changes that haven't been shared yet */
  unsharedChanges: boolean;
};

type AudienceRow = { entry_id: string; profile_id: string | null; is_subject: boolean; revoked_at: string | null };

/** Stable order: newest work date first, then newest saved, then id. */
export function sortCards<T extends { workDate: string; createdAt: string; id: string }>(cards: T[]): T[] {
  return [...cards].sort((a, b) => b.workDate.localeCompare(a.workDate) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

export type StaffWork = {
  ready: boolean;
  cards: EntryCard[];
  people: GrowthPerson[];
  names: Map<string, string>;
};

/** Every entry about one staff member that the viewer may see. */
export async function getStaffWork(staffId: string, viewer: GrowthViewer, opts: { cycleId?: string; includeArchived?: boolean } = {}): Promise<StaffWork> {
  const supabase = createClient();
  let own = db(supabase).from("growth_entries").select("*").eq("staff_id", staffId).eq("author_id", viewer.profileId);
  let shared = db(supabase).from("growth_entry_versions").select("*").eq("staff_id", staffId);
  if (opts.cycleId) own = own.eq("cycle_id", opts.cycleId);
  const [ownRes, verRes, people] = await Promise.all([own, shared, getGrowthPeople(staffId)]);
  if (growthMissing(ownRes.error) || growthMissing(verRes.error)) return { ready: false, cards: [], people: [], names: new Map() };
  const names = new Map<string, string>(people.map((p) => [p.profileId, p.name]));
  names.set(viewer.profileId, viewer.name);

  const mineRows = (ownRes.data ?? []) as EntryRow[];
  const mineIds = new Set(mineRows.map((r) => r.id));
  // Latest shared version of everything else.
  const latest = new Map<string, EntryRow>();
  for (const v of (verRes.data ?? []) as Array<EntryRow & { entry_id: string }>) {
    if (mineIds.has(v.entry_id)) continue;
    const was = latest.get(v.entry_id);
    if (!was || v.version > was.version) latest.set(v.entry_id, { ...v, id: v.entry_id });
  }
  const ids = [...mineIds, ...latest.keys()];
  const [audRes, repRes] = ids.length
    ? await Promise.all([
        db(supabase).from("growth_entry_audience").select("entry_id, profile_id, is_subject, revoked_at").in("entry_id", ids),
        db(supabase).from("growth_replies").select("entry_id").in("entry_id", ids),
      ])
    : [{ data: [] }, { data: [] }];
  const audience = new Map<string, AudienceRow[]>();
  for (const a of ((audRes as any).data ?? []) as AudienceRow[]) {
    if (a.revoked_at) continue;
    audience.set(a.entry_id, [...(audience.get(a.entry_id) ?? []), a]);
  }
  const replies = new Map<string, number>();
  for (const r of ((repRes as any).data ?? []) as Array<{ entry_id: string }>) replies.set(r.entry_id, (replies.get(r.entry_id) ?? 0) + 1);
  const subjectName = people.find((p) => p.subject)?.name ?? null;

  const audienceLabel = (entryId: string, authorId: string, status: string) => {
    if (status !== "shared") return "Only me";
    const rows = audience.get(entryId) ?? [];
    const who = [
      ...(rows.some((r) => r.is_subject) && subjectName ? [subjectName] : rows.some((r) => r.is_subject) ? ["The staff member"] : []),
      ...rows.filter((r) => r.profile_id).map((r) => names.get(r.profile_id as string) ?? "Someone assigned"),
    ];
    const withAuthor = [names.get(authorId) ?? "Author", ...who.filter((n) => n !== names.get(authorId))];
    return withAuthor.length <= 1 ? "Only me" : nameList(withAuthor.map((n) => n.split(" ")[0]));
  };

  const toCard = (r: EntryRow, mine: boolean, cycleId: string): EntryCard => ({
    id: r.id,
    cycleId,
    staffId: r.staff_id,
    title: r.title,
    workType: r.work_type,
    typeLabel: WORK_TYPE_LABEL[r.work_type] ?? "Work",
    workDate: r.work_date,
    kind: r.kind,
    authorId: r.author_id,
    authorName: names.get(r.author_id) ?? "Someone",
    mine,
    status: mine ? ((r.status ?? "draft") as "draft" | "shared") : "shared",
    archived: Boolean(r.archived_at),
    audience: audienceLabel(r.id, r.author_id, mine ? r.status ?? "draft" : "shared"),
    replies: replies.get(r.id) ?? 0,
    fileType: r.file_type,
    createdAt: r.created_at ?? r.shared_at ?? "",
    unsharedChanges: mine && r.status === "shared" && (r.shared_version ?? 0) !== r.version,
  });

  let cards = [
    ...mineRows.map((r) => toCard(r, true, r.cycle_id)),
    ...[...latest.values()].map((r) => toCard(r, false, r.cycle_id)),
  ];
  if (opts.cycleId) cards = cards.filter((c) => c.cycleId === opts.cycleId);
  if (!opts.includeArchived) cards = cards.filter((c) => !c.archived);
  return { ready: true, cards: sortCards(cards), people, names };
}

// ---------------------------------------------------------------------------
// One entry

export type ReplyView = { id: string; authorId: string; authorName: string; authorTitle: string | null; kind: string; body: string; link: string | null; createdAt: string; mine: boolean };
export type EntryDetail = {
  entry: EntryRow;
  cycle: { id: string; title: string; status: string } | null;
  staff: { id: string; name: string; roomId: string | null };
  mine: boolean;
  status: "draft" | "shared";
  archived: boolean;
  /** Who can read the shared version (named), and whether the staff member's own login can. */
  audience: { people: Array<{ profileId: string; name: string }>; subject: boolean };
  replies: ReplyView[];
  versions: Array<{ version: number; sharedAt: string; sharedBy: string }>;
  /** the version being shown when it isn't the working copy */
  viewingVersion: number | null;
  canEdit: boolean;
  canReply: boolean;
  people: GrowthPerson[];
  authorName: string;
};

export async function getEntryDetail(entryId: string, viewer: GrowthViewer, version?: number): Promise<EntryDetail | null> {
  const supabase = createClient();
  const own = await db(supabase).from("growth_entries").select("*").eq("id", entryId).maybeSingle();
  if (growthMissing(own.error)) return null;
  const mineRow = own.data as EntryRow | null;
  const verRes = await db(supabase).from("growth_entry_versions").select("*").eq("entry_id", entryId).order("version", { ascending: false });
  const versions = ((verRes.data ?? []) as Array<EntryRow & { entry_id: string; shared_at: string; shared_by: string }>);
  if (!mineRow && versions.length === 0) return null;
  let shown: EntryRow;
  let viewingVersion: number | null = null;
  if (mineRow && !version) shown = mineRow;
  else {
    const v = version ? versions.find((x) => x.version === version) : versions[0];
    if (!v) return null;
    shown = { ...v, id: entryId };
    viewingVersion = v.version;
  }
  const staffId = shown.staff_id;
  const [people, audRes, repRes, staffRes, cycles] = await Promise.all([
    getGrowthPeople(staffId),
    db(supabase).from("growth_entry_audience").select("profile_id, is_subject, revoked_at").eq("entry_id", entryId),
    db(supabase).from("growth_replies").select("*").eq("entry_id", entryId).order("created_at", { ascending: true }),
    supabase.from("staff_directory" as any).select("id, full_name, room_id").eq("id", staffId).maybeSingle(),
    getCycleSummaries(staffId),
  ]);
  const names = new Map<string, string>(people.map((p) => [p.profileId, p.name]));
  names.set(viewer.profileId, viewer.name);
  const titles = new Map<string, string | null>(people.map((p) => [p.profileId, p.title]));
  const cycleId = shown.cycle_id;
  const cycle = cycles.find((c) => c.id === cycleId) ?? null;
  const active = ((audRes.data ?? []) as AudienceRow[]).filter((a) => !a.revoked_at);
  const status: "draft" | "shared" = mineRow ? ((mineRow.status ?? "draft") as "draft" | "shared") : "shared";
  const archived = Boolean(mineRow?.archived_at);
  const open = cycle ? cycle.status === "open" : Boolean(mineRow);
  const staff = staffRes.data as { id: string; full_name: string; room_id: string | null } | null;
  return {
    entry: shown,
    cycle: cycle ? { id: cycle.id, title: cycle.title, status: cycle.status } : null,
    staff: { id: staffId, name: staff?.full_name ?? people.find((p) => p.subject)?.name ?? "Staff member", roomId: staff?.room_id ?? null },
    mine: Boolean(mineRow),
    status,
    archived,
    audience: { people: active.filter((a) => a.profile_id).map((a) => ({ profileId: a.profile_id as string, name: names.get(a.profile_id as string) ?? "Someone assigned" })), subject: active.some((a) => a.is_subject) },
    replies: ((repRes.data ?? []) as Array<{ id: string; author_id: string; kind: string; body: string; link_url: string | null; created_at: string }>).map((r) => ({
      id: r.id,
      authorId: r.author_id,
      authorName: names.get(r.author_id) ?? "Someone",
      authorTitle: titles.get(r.author_id) ?? null,
      kind: r.kind,
      body: r.body,
      link: r.link_url,
      createdAt: r.created_at,
      mine: r.author_id === viewer.profileId,
    })),
    versions: versions.map((v) => ({ version: v.version, sharedAt: v.shared_at, sharedBy: names.get(v.shared_by) ?? "Someone" })),
    viewingVersion,
    canEdit: Boolean(mineRow) && !viewingVersion && open && !archived,
    canReply: status === "shared" && !archived && open,
    people,
    authorName: names.get(shown.author_id) ?? "Someone",
  };
}

/** A short-lived link to a file, made only after the database agreed the viewer may read it. Never stored. */
export async function growthFileUrl(path: string): Promise<string | null> {
  const { data, error } = await createClient().storage.from(GROWTH_BUCKET).createSignedUrl(path, 60);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

// ---------------------------------------------------------------------------
// Check-ins

export type CheckinView = {
  id: string;
  staffId: string;
  cycleId: string;
  withProfileId: string;
  withName: string;
  withTitle: string | null;
  kind: "checkin" | "mentoring";
  scheduledOn: string;
  scheduledTime: string | null;
  purpose: string | null;
  nextStep: string | null;
  nextStepOwner: string | null;
  nextStepDue: string | null;
  status: "proposed" | "agreed" | "completed" | "cancelled";
  entryId: string | null;
  version: number;
};

export async function getCheckins(staffId: string | null, people?: GrowthPerson[]): Promise<CheckinView[]> {
  const supabase = createClient();
  let q = db(supabase).from("growth_checkins").select("*").order("scheduled_on", { ascending: true });
  if (staffId) q = q.eq("staff_id", staffId);
  const { data, error } = await q;
  if (error) return [];
  const names = new Map<string, { name: string; title: string | null }>((people ?? []).map((p) => [p.profileId, { name: p.name, title: p.title }]));
  return ((data ?? []) as any[]).map((c) => ({
    id: c.id,
    staffId: c.staff_id,
    cycleId: c.cycle_id,
    withProfileId: c.with_profile_id,
    withName: names.get(c.with_profile_id)?.name ?? "Someone assigned",
    withTitle: names.get(c.with_profile_id)?.title ?? null,
    kind: c.kind,
    scheduledOn: c.scheduled_on,
    scheduledTime: c.scheduled_time,
    purpose: c.purpose,
    nextStep: c.next_step,
    nextStepOwner: c.next_step_owner,
    nextStepDue: c.next_step_due,
    status: c.status,
    entryId: c.entry_id,
    version: c.version,
  }));
}

/** The next proposed or agreed check-in from today (NZ). */
export function nextCheckin(list: CheckinView[], today = nzTodayDateString()): CheckinView | null {
  return list.filter((c) => (c.status === "agreed" || c.status === "proposed") && c.scheduledOn >= today).sort((a, b) => a.scheduledOn.localeCompare(b.scheduledOn) || (a.scheduledTime ?? "").localeCompare(b.scheduledTime ?? ""))[0] ?? null;
}

// ---------------------------------------------------------------------------
// Reviews

export type ReviewRow = {
  id: string;
  cycle_id: string;
  staff_id: string;
  reviewer_id: string;
  framework: string;
  certificate_type: string | null;
  participation: string | null;
  changes_text: string | null;
  judgement: string | null;
  te_reo_progress: string | null;
  next_steps: string | null;
  support_plan: string | null;
  follow_up_on: string | null;
  eligibility_confirmed: boolean;
  status: "draft" | "issued";
  statement_version: number;
  supersedes_id: string | null;
  correction_reason: string | null;
  pdf_path: string | null;
  issued_at: string | null;
  issued_on: string | null;
  edit_version: number;
};
export type ReviewItem = { review_id: string; entry_version_id: string; title: string; work_type: string; work_date: string };

export async function getReviews(staffId: string): Promise<{ reviews: ReviewRow[]; items: ReviewItem[]; acks: Array<{ review_id: string; acknowledged_at: string; response: string | null }> }> {
  const supabase = createClient();
  const { data, error } = await db(supabase).from("growth_reviews").select("*").eq("staff_id", staffId).order("created_at", { ascending: false });
  if (error) return { reviews: [], items: [], acks: [] };
  const reviews = (data ?? []) as ReviewRow[];
  const ids = reviews.map((r) => r.id);
  if (!ids.length) return { reviews, items: [], acks: [] };
  const [items, acks] = await Promise.all([
    db(supabase).from("growth_review_items").select("*").in("review_id", ids),
    db(supabase).from("growth_review_acks").select("*").in("review_id", ids),
  ]);
  return { reviews, items: (items.data ?? []) as ReviewItem[], acks: (acks.data ?? []) as any[] };
}

/** Versions the reviewer can select: shared with them (or written by them) about this staff member, in this cycle. */
export async function getReviewableVersions(staffId: string, cycleId: string, viewer: GrowthViewer) {
  const work = await getStaffWork(staffId, viewer, { cycleId });
  const supabase = createClient();
  const shared = work.cards.filter((c) => c.status === "shared");
  if (!shared.length) return [];
  const { data } = await db(supabase).from("growth_entry_versions").select("id, entry_id, version, title, work_type, work_date").in("entry_id", shared.map((c) => c.id));
  const latest = new Map<string, any>();
  for (const v of (data ?? []) as any[]) if (!latest.get(v.entry_id) || latest.get(v.entry_id).version < v.version) latest.set(v.entry_id, v);
  return shared.flatMap((c) => (latest.get(c.id) ? [{ versionId: latest.get(c.id).id as string, entryId: c.id, version: latest.get(c.id).version as number, title: c.title, typeLabel: c.typeLabel, workType: c.workType, workDate: c.workDate, authorName: c.authorName }] : []));
}

// ---------------------------------------------------------------------------
// Supporting kaiako (stage 3)

export type CoachingItem = { entryId: string; staffId: string; staffName: string; roomId: string | null; title: string; typeLabel: string; workDate: string; sharedAt: string; awaiting: boolean };

export async function getCoaching(viewer: GrowthViewer): Promise<{ assignments: MyAssignment[]; items: CoachingItem[]; checkins: Array<CheckinView & { staffName: string }>; people: Map<string, GrowthPerson[]> }> {
  const assignments = (await getMyAssignments()).filter((a) => a.capability === "coach" || a.capability === "mentor" || a.capability === "work");
  const staffIds = [...new Set(assignments.map((a) => a.staffId))];
  if (!staffIds.length) return { assignments, items: [], checkins: [], people: new Map() };
  const supabase = createClient();
  const [verRes, peopleList, checkins, cycleLists] = await Promise.all([
    db(supabase).from("growth_entry_versions").select("entry_id, cycle_id, staff_id, author_id, version, title, work_type, work_date, shared_at").in("staff_id", staffIds),
    Promise.all(staffIds.map((id) => getGrowthPeople(id))),
    getCheckins(null),
    Promise.all(staffIds.map((id) => getCycleSummaries(id))),
  ]);
  // Closed cycles are read-only, so their work isn't waiting on anyone.
  const openCycles = new Set(cycleLists.flat().filter((c) => c.status === "open").map((c) => c.id));
  const people = new Map(staffIds.map((id, i) => [id, peopleList[i]]));
  const latest = new Map<string, any>();
  for (const v of (verRes.data ?? []) as any[]) {
    if (v.author_id === viewer.profileId || !openCycles.has(v.cycle_id)) continue;
    if (!latest.get(v.entry_id) || latest.get(v.entry_id).version < v.version) latest.set(v.entry_id, v);
  }
  const entryIds = [...latest.keys()];
  const repRes = entryIds.length ? await db(supabase).from("growth_replies").select("entry_id, author_id, created_at").in("entry_id", entryIds) : { data: [] };
  const lastMine = new Map<string, string>();
  for (const r of (repRes.data ?? []) as any[]) if (r.author_id === viewer.profileId && (lastMine.get(r.entry_id) ?? "") < r.created_at) lastMine.set(r.entry_id, r.created_at);
  const staffName = new Map(assignments.map((a) => [a.staffId, a.name]));
  const room = new Map(assignments.map((a) => [a.staffId, a.roomId]));
  const items: CoachingItem[] = [...latest.values()]
    .map((v) => ({
      entryId: v.entry_id,
      staffId: v.staff_id,
      staffName: staffName.get(v.staff_id) ?? "Staff member",
      roomId: room.get(v.staff_id) ?? null,
      title: v.title,
      typeLabel: WORK_TYPE_LABEL[v.work_type] ?? "Work",
      workDate: v.work_date,
      sharedAt: v.shared_at,
      awaiting: (lastMine.get(v.entry_id) ?? "") < v.shared_at,
    }))
    .sort((a, b) => b.sharedAt.localeCompare(a.sharedAt) || a.entryId.localeCompare(b.entryId));
  const withNames = checkins
    .filter((c) => c.withProfileId === viewer.profileId && staffName.has(c.staffId))
    .map((c) => ({ ...c, staffName: staffName.get(c.staffId) ?? "Staff member", withName: viewer.name }));
  return { assignments, items, checkins: withNames, people };
}

// ---------------------------------------------------------------------------
// Settings → Users & access

export type GrantView = { id: string; profileId: string; staffId: string; staffName: string; capability: string; grantedAt: string };

export async function getAllGrants(): Promise<{ ready: boolean; grants: GrantView[] }> {
  const supabase = createClient();
  const { data, error } = await db(supabase).from("growth_assignments").select("id, profile_id, staff_id, capability, granted_at, ended_at").is("ended_at", null);
  if (growthMissing(error)) return { ready: false, grants: [] };
  const { data: staff } = await supabase.from("staff").select("id, full_name");
  const names = new Map(((staff ?? []) as Array<{ id: string; full_name: string }>).map((s) => [s.id, s.full_name]));
  return {
    ready: true,
    grants: ((data ?? []) as any[]).map((g) => ({ id: g.id, profileId: g.profile_id, staffId: g.staff_id, staffName: names.get(g.staff_id) ?? "Staff member", capability: g.capability, grantedAt: g.granted_at })),
  };
}

// ---------------------------------------------------------------------------
// Staff profile → More → Professional growth (stage 1)

export type ProfileGrowth = {
  ready: boolean;
  viewer: { profileId: string; name: string; isAdmin: boolean; isManagement: boolean };
  caps: string[];
  people: GrowthPerson[];
  cards: EntryCard[];
  nextCheckin: CheckinView | null;
  checkins: CheckinView[];
  reviews: Array<{ id: string; cycleId: string; status: string; statementVersion: number; issuedOn: string | null; mine: boolean }>;
  today: string;
};

export async function getProfileGrowth(staffId: string): Promise<ProfileGrowth | null> {
  const viewer = await getGrowthViewer();
  if (!viewer) return null;
  const today = nzTodayDateString();
  const base = { viewer: { profileId: viewer.profileId, name: viewer.name, isAdmin: viewer.isAdmin, isManagement: viewer.isManagement }, today };
  if (!viewer.ready) return { ...base, ready: false, caps: [], people: [], cards: [], nextCheckin: null, checkins: [], reviews: [] };
  const [assignments, work] = await Promise.all([getMyAssignments(), getStaffWork(staffId, viewer, { includeArchived: true })]);
  const checkins = await getCheckins(staffId, work.people);
  const { reviews } = await getReviews(staffId);
  return {
    ...base,
    ready: work.ready,
    caps: [...capabilitiesFor(assignments, staffId)],
    people: work.people,
    cards: work.cards,
    nextCheckin: nextCheckin(checkins, today),
    checkins,
    reviews: reviews.map((r) => ({ id: r.id, cycleId: r.cycle_id, status: r.status, statementVersion: r.statement_version, issuedOn: r.issued_on, mine: r.reviewer_id === viewer.profileId })),
  };
}

// ---------------------------------------------------------------------------
// Editing your own work

export type EditableEntry = {
  staff: { id: string; name: string; roomName: string | null };
  cycles: Array<{ id: string; title: string; status: string }>;
  goals: Array<{ id: string; cycleId: string; description: string; isFocus: boolean }>;
  people: GrowthPerson[];
  existing: {
    id: string; version: number; status: "draft" | "shared"; sharedVersion: number; cycleId: string; kind: "note" | "file" | "link" | "reference"; workType: string; title: string; workDate: string;
    tried: string | null; tamariki: string | null; nextTry: string | null; contribution: string | null; linkUrl: string | null;
    file: { path: string; name: string; type: "pdf" | "docx"; size: number } | null; goalId: string | null; strands: string[]; standards: number[]; provider: string | null; hours: number | null; attendance: string | null;
    audience: { people: string[]; subject: boolean }; decided: string[];
  };
};

export async function getEditableEntry(entryId: string, viewer: GrowthViewer): Promise<EditableEntry | null> {
  const supabase = createClient();
  const { data: row } = await db(supabase).from("growth_entries").select("*").eq("id", entryId).eq("author_id", viewer.profileId).maybeSingle();
  const e = row as (EntryRow & { status: "draft" | "shared"; shared_version: number }) | null;
  if (!e) return null;
  const [cycles, people, aud, dec, staffRes] = await Promise.all([
    getCycleSummaries(e.staff_id),
    getGrowthPeople(e.staff_id),
    db(supabase).from("growth_entry_audience").select("profile_id, is_subject, revoked_at").eq("entry_id", entryId),
    db(supabase).from("growth_suggestion_decisions").select("suggestion").eq("entry_id", entryId),
    supabase.from("staff_directory" as any).select("id, full_name, room_id").eq("id", e.staff_id).maybeSingle(),
  ]);
  const cycle = cycles.find((c) => c.id === e.cycle_id);
  if (!cycle || cycle.status !== "open" || e.archived_at) return null;
  const staff = staffRes.data as { id: string; full_name: string; room_id: string | null } | null;
  const room = staff?.room_id ? ((await supabase.from("roster_rooms").select("name").eq("id", staff.room_id).maybeSingle()).data as { name?: string } | null)?.name ?? null : null;
  const active = ((aud.data ?? []) as AudienceRow[]).filter((a) => !a.revoked_at);
  return {
    staff: { id: e.staff_id, name: staff?.full_name ?? "Staff member", roomName: room },
    cycles: cycles.map((c) => ({ id: c.id, title: c.title, status: c.status })),
    goals: cycles.flatMap((c) => c.goals.map((g) => ({ id: g.id, cycleId: c.id, description: g.description, isFocus: g.is_focus }))),
    people,
    existing: {
      id: e.id, version: e.version, status: e.status, sharedVersion: e.shared_version, cycleId: e.cycle_id, kind: e.kind, workType: e.work_type, title: e.title, workDate: e.work_date,
      tried: e.tried, tamariki: e.tamariki, nextTry: e.next_try, contribution: e.contribution, linkUrl: e.link_url,
      file: e.file_path && e.file_name && e.file_type ? { path: e.file_path, name: e.file_name, type: e.file_type, size: e.file_size ?? 0 } : null,
      goalId: e.goal_id, strands: e.strands ?? [], standards: (e.standards ?? []).map(Number), provider: e.provider, hours: e.hours === null ? null : Number(e.hours), attendance: e.attendance,
      audience: { people: active.filter((a) => a.profile_id).map((a) => a.profile_id as string), subject: active.some((a) => a.is_subject) },
      decided: ((dec.data ?? []) as Array<{ suggestion: string }>).map((d) => d.suggestion),
    },
  };
}

// ---------------------------------------------------------------------------
// The reviewer's workspace (stage 4)

export type ReviewWorkspaceData = {
  state: "ok" | "not_reviewer" | "own" | "no_cycle" | "setup";
  staff: { id: string; name: string; roomName: string | null };
  cycles: Array<{ id: string; title: string; status: string }>;
  cycleId: string | null;
  review: ReviewRow | null;
  history: ReviewRow[];
  items: ReviewItem[];
  ack: { acknowledged_at: string; response: string | null } | null;
  reviewable: Awaited<ReturnType<typeof getReviewableVersions>>;
  people: GrowthPerson[];
  mentoring: CheckinView[];
  today: string;
};

export async function getReviewWorkspace(staffId: string, cycleParam: string | null): Promise<ReviewWorkspaceData | null> {
  const viewer = await getGrowthViewer();
  if (!viewer) return null;
  const supabase = createClient();
  const today = nzTodayDateString();
  const staffRes = await supabase.from("staff_directory" as any).select("id, full_name, room_id").eq("id", staffId).maybeSingle();
  const staffRow = staffRes.data as { id: string; full_name: string; room_id: string | null } | null;
  const room = staffRow?.room_id ? ((await supabase.from("roster_rooms").select("name").eq("id", staffRow.room_id).maybeSingle()).data as { name?: string } | null)?.name ?? null : null;
  const staff = { id: staffId, name: staffRow?.full_name ?? "Staff member", roomName: room };
  const empty = { staff, cycles: [], cycleId: null, review: null, history: [], items: [], ack: null, reviewable: [], people: [], mentoring: [], today };
  if (!viewer.ready) return { ...empty, state: "setup" };
  if (viewer.staffId === staffId) return { ...empty, state: "own" };
  const caps = capabilitiesFor(await getMyAssignments(), staffId);
  if (!caps.has("review")) return { ...empty, state: "not_reviewer" };
  const cycles = await getCycleSummaries(staffId);
  const cycle = cycles.find((c) => c.id === cycleParam) ?? currentCycle(cycles) ?? cycles[0] ?? null;
  if (!cycle) return { ...empty, state: "no_cycle" };
  const [{ reviews, items, acks }, reviewable, people] = await Promise.all([getReviews(staffId), getReviewableVersions(staffId, cycle.id, viewer), getGrowthPeople(staffId)]);
  const forCycle = reviews.filter((r) => r.cycle_id === cycle.id).sort((a, b) => b.statement_version - a.statement_version);
  const review = forCycle.find((r) => r.status === "draft") ?? forCycle[0] ?? null;
  const mentoring = (await getCheckins(staffId, people)).filter((c) => c.kind === "mentoring" && c.cycleId === cycle.id);
  return {
    state: "ok",
    staff,
    cycles: cycles.map((c) => ({ id: c.id, title: c.title, status: c.status })),
    cycleId: cycle.id,
    review,
    history: forCycle,
    items: review ? items.filter((i) => i.review_id === review.id) : [],
    ack: review ? acks.find((a) => a.review_id === review.id) ?? null : null,
    reviewable,
    people,
    mentoring,
    today,
  };
}

// ---------------------------------------------------------------------------
// My growth (stage 2): a staff member's own private workspace

export type MyGrowth = {
  state: "ok" | "unlinked" | "setup" | "signed_out";
  viewer: GrowthViewer | null;
  staff: { id: string; name: string; roomName: string | null } | null;
  cycles: CycleSummary[];
  current: CycleSummary | null;
  people: GrowthPerson[];
  cards: EntryCard[];
  next: CheckinView | null;
  checkins: CheckinView[];
  statements: Array<{ id: string; cycleTitle: string; version: number; issuedOn: string | null; acknowledged: boolean; supersededBy: string | null }>;
  assignments: MyAssignment[];
  today: string;
};

export async function getMyGrowth(): Promise<MyGrowth> {
  const today = nzTodayDateString();
  const viewer = await getGrowthViewer();
  const base: MyGrowth = { state: "signed_out", viewer, staff: null, cycles: [], current: null, people: [], cards: [], next: null, checkins: [], statements: [], assignments: [], today };
  if (!viewer) return base;
  if (!viewer.ready) return { ...base, state: "setup" };
  const assignments = await getMyAssignments();
  // A login that isn't linked to a current staff member has no private workspace.
  if (!viewer.staffId) return { ...base, state: "unlinked", assignments };
  const supabase = createClient();
  const [cycles, work, staffRes] = await Promise.all([
    getCycleSummaries(viewer.staffId),
    getStaffWork(viewer.staffId, viewer, { includeArchived: true }),
    supabase.from("staff_directory" as any).select("id, full_name, room_id").eq("id", viewer.staffId).maybeSingle(),
  ]);
  const staffRow = staffRes.data as { id: string; full_name: string; room_id: string | null } | null;
  const room = staffRow?.room_id ? ((await supabase.from("roster_rooms").select("name").eq("id", staffRow.room_id).maybeSingle()).data as { name?: string } | null)?.name ?? null : null;
  const [checkins, { reviews, acks }] = await Promise.all([getCheckins(viewer.staffId, work.people), getReviews(viewer.staffId)]);
  const issued = reviews.filter((r) => r.status === "issued");
  return {
    ...base,
    state: "ok",
    staff: { id: viewer.staffId, name: staffRow?.full_name ?? viewer.name, roomName: room },
    cycles,
    current: currentCycle(cycles),
    people: work.people,
    cards: work.cards,
    next: nextCheckin(checkins, today),
    checkins,
    statements: issued
      .map((r) => ({
        id: r.id,
        cycleTitle: cycles.find((c) => c.id === r.cycle_id)?.title ?? "Growth cycle",
        version: r.statement_version,
        issuedOn: r.issued_on,
        acknowledged: acks.some((a) => a.review_id === r.id),
        supersededBy: issued.find((x) => x.supersedes_id === r.id)?.id ?? null,
      }))
      .sort((a, b) => (b.issuedOn ?? "").localeCompare(a.issuedOn ?? "")),
    assignments,
  };
}

// ---------------------------------------------------------------------------
// Link existing work (stage 5)

export async function getLinkSources(staffId: string, viewer: GrowthViewer, storiesOn: boolean) {
  const { buildLinkSources } = await import("@/lib/growth/sources");
  const supabase = createClient();
  const [work, checkins] = await Promise.all([getStaffWork(staffId, viewer), getCheckins(staffId)]);
  // First aid bookings: read with the viewer's own access (management only
  // under 0152). Never the calendar link column.
  let firstAid: Array<{ id: string; provider: string; courseType: string; courseDate: string; cancelled: boolean }> = [];
  const att = await db(supabase).from("first_aid_booking_attendees").select("booking_id, removed_at").eq("staff_id", staffId);
  if (!att.error && att.data?.length) {
    const ids = (att.data as Array<{ booking_id: string; removed_at: string | null }>).filter((a) => !a.removed_at).map((a) => a.booking_id);
    if (ids.length) {
      const b = await db(supabase).from("first_aid_bookings").select("id, provider, course_type, course_date, status").in("id", ids);
      firstAid = ((b.data ?? []) as any[]).map((x) => ({ id: x.id, provider: x.provider, courseType: x.course_type, courseDate: x.course_date, cancelled: x.status === "cancelled" }));
    }
  }
  let stories: Array<{ id: string; title: string; storyDate: string }> = [];
  if (storiesOn) {
    const s = await db(supabase).from("learning_stories").select("id, title, story_date").eq("author_staff_id", staffId).order("story_date", { ascending: false }).limit(30);
    if (!s.error) stories = ((s.data ?? []) as any[]).map((x) => ({ id: x.id, title: x.title, storyDate: x.story_date }));
  }
  return buildLinkSources({ cards: work.cards, checkins: checkins.map((c) => ({ id: c.id, scheduledOn: c.scheduledOn, status: c.status, purpose: c.purpose })), firstAid, stories, storiesOn });
}
