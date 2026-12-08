import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getRoomsWithHazardTemplates, getHazardChecklistTemplate } from "@/lib/data/hazard-checks";
import {
  RISK_ORDER,
  CATEGORY_ORDER,
  dayStateOf,
  fridayOf,
  isWeekday,
  nzToday,
  weekDates,
  weekStartOf,
  type DayState,
  type ItemCategory,
  type RiskLevel,
} from "@/lib/health-safety/dates";
import { hazardDateLabel, statusReviewWord } from "@/lib/health-safety/hazard-labels";

// ---------------------------------------------------------------------------
// Types shared with the Health & Safety components
// ---------------------------------------------------------------------------

export type HsRoom = { id: string; name: string; color: string };

export type TodayRoomCheck = {
  room: HsRoom;
  date: string;
  state: DayState;
  checkId: string | null;
  completedBy: string | null;
  completedTime: string | null;
  signedOffAt: string | null;
  hazardsFound: number;
  href: string;
};

export type AttentionItem = {
  key: string;
  kind: "hazard" | "accident" | "drill";
  title: string;
  roomName: string | null;
  risk: RiskLevel | null;
  owner: string | null;
  dueDate: string | null;
  foundOn: string | null;
  overdue: boolean;
  detail: string | null;
  /** Open hazard whose wording says it was dealt with ("removed"), or null. */
  statusReview?: string | null;
  href: string;
};

export type WeekSignoffStatus = {
  room: HsRoom;
  checkId: string | null;
  signedOff: boolean;
  signedOffBy: string | null;
  signedOffAt: string | null;
  daysSignedOff: number;
};

export type HazardView = {
  id: string;
  checkId: string;
  roomId: string;
  roomName: string;
  weekStart: string;
  description: string;
  risk: RiskLevel;
  resolved: boolean;
  resolvedAt: string | null;
  createdAt: string;
  foundOn: string | null;
  owner: string | null;
  dueDate: string | null;
  actionTaken: string | null;
  href: string;
};

export type ChecklistItemView = { key: string; id: string | null; category: ItemCategory; text: string; sortOrder: number; weekTicked: boolean };

export type DayRecord = {
  id: string;
  date: string;
  staffId: string | null;
  staffName: string | null;
  completedTime: string | null;
  signedOff: boolean;
  signedOffAt: string | null;
  savedAt: string | null;
  itemsChecked: string[] | null;
  notes: string | null;
  updatedAt: string | null;
};

export type StaffOption = { id: string; name: string; former: boolean };

// ---------------------------------------------------------------------------
// Schema readiness — migration 0070 adds the per-day, weekly sign-off and
// follow-up columns. Until it runs, every page still works with what the
// database already has.
// ---------------------------------------------------------------------------

export async function healthSafetySchemaReady(): Promise<boolean> {
  const supabase = createClient();
  const [a, b, c] = await Promise.all([
    supabase.from("hazard_check_daily_signoffs").select("id, items_checked, notes, saved_at").limit(1),
    supabase.from("hazard_checks").select("id, week_signed_off, week_signed_off_by, week_signed_off_at, week_signoff_notes").limit(1),
    supabase.from("hazard_log_entries").select("id, found_on, owner, due_date, action_taken").limit(1),
  ]);
  return !a.error && !b.error && !c.error;
}

function roomOf(r: any): HsRoom {
  return { id: r.id, name: r.name, color: r.color };
}

async function staffNames(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter((x): x is string => Boolean(x))));
  if (unique.length === 0) return new Map();
  const supabase = createClient();
  const { data } = await supabase.from("staff").select("id, full_name").in("id", unique);
  return new Map(((data ?? []) as any[]).map((s) => [s.id as string, s.full_name as string]));
}

export async function getStaffOptions(): Promise<StaffOption[]> {
  const supabase = createClient();
  const { data } = await supabase.from("staff").select("id, full_name, status").order("full_name", { ascending: true });
  const list = ((data ?? []) as any[]).map((s) => ({ id: s.id as string, name: s.full_name as string, former: s.status === "former" }));
  return [...list.filter((s) => !s.former), ...list.filter((s) => s.former)];
}

export function dayHref(roomId: string, date: string): string {
  return `/records/hazards/rooms/${roomId}/${date}`;
}

function hazardHref(h: { id: string; checkId: string; roomId: string; foundOn: string | null }): string {
  return h.foundOn ? `${dayHref(h.roomId, h.foundOn)}#hazard-${h.id}` : `/records/hazards/${h.checkId}#hazard-${h.id}`;
}

async function mapHazards(rows: any[]): Promise<HazardView[]> {
  if (rows.length === 0) return [];
  const supabase = createClient();
  const checkIds = Array.from(new Set(rows.map((r) => r.check_id as string)));
  const { data: checks } = await supabase.from("hazard_checks").select("id, room_id, week_start_date").in("id", checkIds);
  const checkById = new Map(((checks ?? []) as any[]).map((c) => [c.id as string, c]));
  const roomIds = Array.from(new Set(((checks ?? []) as any[]).map((c) => c.room_id as string)));
  const { data: rooms } = roomIds.length ? await supabase.from("roster_rooms").select("id, name").in("id", roomIds) : { data: [] };
  const roomName = new Map(((rooms ?? []) as any[]).map((r) => [r.id as string, r.name as string]));
  return rows.map((r) => {
    const check = checkById.get(r.check_id);
    const view = {
      id: r.id as string,
      checkId: r.check_id as string,
      roomId: (check?.room_id as string) ?? "",
      roomName: check ? roomName.get(check.room_id) ?? "Unknown room" : "Unknown room",
      weekStart: (check?.week_start_date as string) ?? "",
      description: r.hazard_description as string,
      risk: (r.risk_level ?? "low") as RiskLevel,
      resolved: Boolean(r.resolved),
      resolvedAt: (r.resolved_at as string | null) ?? null,
      createdAt: r.created_at as string,
      foundOn: (r.found_on as string | null) ?? null,
      owner: (r.owner as string | null) ?? null,
      dueDate: (r.due_date as string | null) ?? null,
      actionTaken: (r.action_taken as string | null) ?? null,
      href: "",
    };
    view.href = hazardHref(view);
    return view;
  });
}

function sortOpenHazards(list: HazardView[]): HazardView[] {
  return list.slice().sort((a, b) => {
    const r = RISK_ORDER[a.risk] - RISK_ORDER[b.risk];
    if (r !== 0) return r;
    const ad = a.dueDate ?? "9999-12-31";
    const bd = b.dueDate ?? "9999-12-31";
    if (ad !== bd) return ad < bd ? -1 : 1;
    return a.createdAt < b.createdAt ? -1 : 1;
  });
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

export type HealthSafetyOverview = {
  today: string;
  schemaReady: boolean;
  rooms: TodayRoomCheck[];
  attention: AttentionItem[];
  week: { start: string; friday: string; rooms: WeekSignoffStatus[] };
  counts: { openHazards: number | null; accidents: number | null; drills: number | null; roomsSignedOffToday: number; roomCount: number };
};

export async function getTodayRoomChecks(today: string, ready: boolean): Promise<TodayRoomCheck[]> {
  const rooms = await getRoomsWithHazardTemplates();
  if (rooms.length === 0) return [];
  const supabase = createClient();
  const weekStart = weekStartOf(today);
  const { data: checks } = await supabase
    .from("hazard_checks")
    .select("id, room_id")
    .eq("week_start_date", weekStart)
    .in("room_id", rooms.map((r) => r.id));
  const checkByRoom = new Map(((checks ?? []) as any[]).map((c) => [c.room_id as string, c.id as string]));
  const checkIds = Array.from(checkByRoom.values());

  const [{ data: dayRows }, { data: found }] = await Promise.all([
    checkIds.length
      ? supabase.from("hazard_check_daily_signoffs").select("*").in("check_id", checkIds).eq("check_date", today)
      : Promise.resolve({ data: [] as any[] }),
    checkIds.length && ready
      ? supabase.from("hazard_log_entries").select("id, check_id").in("check_id", checkIds).eq("found_on", today)
      : Promise.resolve({ data: [] as any[] }),
  ]);
  const rowByCheck = new Map(((dayRows ?? []) as any[]).map((r) => [r.check_id as string, r]));
  const names = await staffNames(((dayRows ?? []) as any[]).map((r) => r.staff_id));
  const foundByCheck = new Map<string, number>();
  ((found ?? []) as any[]).forEach((f) => foundByCheck.set(f.check_id, (foundByCheck.get(f.check_id) ?? 0) + 1));

  return rooms.map((room) => {
    const checkId = checkByRoom.get(room.id) ?? null;
    const row = checkId ? rowByCheck.get(checkId) ?? null : null;
    return {
      room: roomOf(room),
      date: today,
      state: dayStateOf(row, today, today),
      checkId,
      completedBy: row?.staff_id ? names.get(row.staff_id) ?? null : null,
      completedTime: row?.completed_time ?? null,
      signedOffAt: row?.signed_off_at ?? null,
      hazardsFound: checkId ? foundByCheck.get(checkId) ?? 0 : 0,
      href: dayHref(room.id, today),
    };
  });
}

export async function getWeekSignoffs(weekStart: string, ready: boolean): Promise<WeekSignoffStatus[]> {
  const rooms = await getRoomsWithHazardTemplates();
  if (rooms.length === 0) return [];
  const supabase = createClient();
  const { data: checks } = await supabase
    .from("hazard_checks")
    .select(ready ? "id, room_id, week_signed_off, week_signed_off_by, week_signed_off_at" : "id, room_id")
    .eq("week_start_date", weekStart)
    .in("room_id", rooms.map((r) => r.id));
  const list = (checks ?? []) as any[];
  const ids = list.map((c) => c.id as string);
  const { data: days } = ids.length
    ? await supabase.from("hazard_check_daily_signoffs").select("check_id, signed_off").in("check_id", ids)
    : { data: [] as any[] };
  const signedDays = new Map<string, number>();
  ((days ?? []) as any[]).forEach((d) => d.signed_off && signedDays.set(d.check_id, (signedDays.get(d.check_id) ?? 0) + 1));
  const names = await staffNames(list.map((c) => c.week_signed_off_by));
  const byRoom = new Map(list.map((c) => [c.room_id as string, c]));
  return rooms.map((room) => {
    const c = byRoom.get(room.id);
    return {
      room: roomOf(room),
      checkId: c?.id ?? null,
      signedOff: Boolean(c?.week_signed_off),
      signedOffBy: c?.week_signed_off_by ? names.get(c.week_signed_off_by) ?? null : null,
      signedOffAt: c?.week_signed_off_at ?? null,
      daysSignedOff: c ? signedDays.get(c.id) ?? 0 : 0,
    };
  });
}

export async function getOpenHazards(): Promise<HazardView[] | null> {
  const supabase = createClient();
  const { data, error } = await supabase.from("hazard_log_entries").select("*").eq("resolved", false).order("created_at", { ascending: true });
  if (error) return null;
  return sortOpenHazards(await mapHazards((data ?? []) as any[]));
}

async function getAccidentFollowUps(): Promise<{ items: AttentionItem[]; total: number | null }> {
  const supabase = createClient();
  // Only the date and whether a parent has signed — no child or incident
  // details leave the record itself.
  const { data, error } = await supabase
    .from("accident_illness_records")
    .select("id, incident_date, parent_signed")
    .order("incident_date", { ascending: false });
  if (error) return { items: [], total: null };
  const rows = (data ?? []) as any[];
  const items = rows
    .filter((r) => !r.parent_signed)
    .map((r) => ({
      key: `accident-${r.id}`,
      kind: "accident" as const,
      title: "Parent signature not recorded",
      roomName: null,
      risk: null,
      owner: null,
      dueDate: null,
      foundOn: r.incident_date as string,
      overdue: false,
      detail: "Accident or illness record",
      href: `/records/accidents-illness/${r.id}`,
    }));
  return { items, total: rows.length };
}

async function getDrillStatus(today: string): Promise<{ item: AttentionItem | null; total: number | null }> {
  const supabase = createClient();
  const { data, error } = await supabase.from("emergency_drills").select("id, drill_date, next_due_date").order("drill_date", { ascending: false });
  if (error) return { item: null, total: null };
  const rows = (data ?? []) as any[];
  const latest = rows[0];
  if (latest?.next_due_date && latest.next_due_date <= today) {
    return {
      total: rows.length,
      item: {
        key: "drill-due",
        kind: "drill",
        title: "Emergency drill due",
        roomName: null,
        risk: null,
        owner: null,
        dueDate: latest.next_due_date,
        foundOn: null,
        overdue: latest.next_due_date < today,
        detail: "Emergency drills",
        href: "/emergency-drills",
      },
    };
  }
  return { item: null, total: rows.length };
}

export async function getHealthSafetyOverview(): Promise<HealthSafetyOverview> {
  const today = nzToday();
  const ready = await healthSafetySchemaReady();
  const weekStart = weekStartOf(today);
  const [rooms, week, hazards, accidents, drills] = await Promise.all([
    getTodayRoomChecks(today, ready),
    getWeekSignoffs(weekStart, ready),
    getOpenHazards(),
    getAccidentFollowUps(),
    getDrillStatus(today),
  ]);

  const hazardItems: AttentionItem[] = (hazards ?? []).map((h) => ({
    key: `hazard-${h.id}`,
    kind: "hazard",
    title: h.description,
    roomName: h.roomName,
    risk: h.risk,
    owner: h.owner,
    dueDate: h.dueDate,
    // Only the recorded found_on counts as "found"; otherwise the label
    // gives the check week and the day it was logged (hazard-labels.ts).
    foundOn: h.foundOn,
    overdue: Boolean(h.dueDate && h.dueDate < today),
    detail: hazardDateLabel(h, today),
    statusReview: statusReviewWord(h),
    href: h.href,
  }));

  return {
    today,
    schemaReady: ready,
    rooms,
    attention: [...(drills.item ? [drills.item] : []), ...hazardItems, ...accidents.items],
    week: { start: weekStart, friday: fridayOf(weekStart), rooms: week },
    counts: {
      openHazards: hazards ? hazards.length : null,
      accidents: accidents.total,
      drills: drills.total,
      roomsSignedOffToday: rooms.filter((r) => r.state === "signed_off").length,
      roomCount: rooms.length,
    },
  };
}

// ---------------------------------------------------------------------------
// One room's record for one day
// ---------------------------------------------------------------------------

export type DailyCheckData = {
  today: string;
  date: string;
  room: HsRoom;
  rooms: HsRoom[];
  schemaReady: boolean;
  checkId: string | null;
  items: ChecklistItemView[];
  day: DayRecord | null;
  state: DayState;
  hazards: HazardView[];
  hazardsScope: "day" | "week";
  staff: StaffOption[];
  hasPhoto: boolean;
  weekSignedOff: boolean;
};

export async function getDailyCheck(roomId: string, date: string): Promise<DailyCheckData | null> {
  const rooms = await getRoomsWithHazardTemplates();
  const room = rooms.find((r) => r.id === roomId);
  if (!room) return null;
  const today = nzToday();
  const ready = await healthSafetySchemaReady();
  const supabase = createClient();
  const weekStart = weekStartOf(date);

  const { data: check } = await supabase
    .from("hazard_checks")
    .select("*")
    .eq("room_id", roomId)
    .eq("week_start_date", weekStart)
    .maybeSingle();
  const c = check as any;

  let items: ChecklistItemView[];
  let day: DayRecord | null = null;
  let hazards: HazardView[] = [];

  if (c) {
    const [{ data: itemRows }, { data: dayRow }, { data: hazardRows }] = await Promise.all([
      supabase.from("hazard_check_items").select("*").eq("check_id", c.id).order("sort_order", { ascending: true }),
      supabase.from("hazard_check_daily_signoffs").select("*").eq("check_id", c.id).eq("check_date", date).maybeSingle(),
      ready
        ? supabase.from("hazard_log_entries").select("*").eq("check_id", c.id).eq("found_on", date).order("created_at", { ascending: true })
        : supabase.from("hazard_log_entries").select("*").eq("check_id", c.id).order("created_at", { ascending: true }),
    ]);
    items = ((itemRows ?? []) as any[]).map((i) => ({
      key: `${i.category}|${i.sort_order}|${i.item_text}`,
      id: i.id,
      category: i.category,
      text: i.item_text,
      sortOrder: i.sort_order,
      weekTicked: Boolean(i.is_checked),
    }));
    const d = dayRow as any;
    if (d) {
      const names = await staffNames([d.staff_id]);
      day = {
        id: d.id,
        date: d.check_date,
        staffId: d.staff_id ?? null,
        staffName: d.staff_id ? names.get(d.staff_id) ?? null : null,
        completedTime: d.completed_time ?? null,
        signedOff: Boolean(d.signed_off),
        signedOffAt: d.signed_off_at ?? null,
        savedAt: d.saved_at ?? null,
        itemsChecked: Array.isArray(d.items_checked) ? d.items_checked : null,
        notes: d.notes ?? null,
        updatedAt: d.updated_at ?? null,
      };
    }
    hazards = await mapHazards((hazardRows ?? []) as any[]);
  } else {
    const template = await getHazardChecklistTemplate(roomId);
    items = template.map((t) => ({
      key: `${t.category}|${t.sort_order}|${t.item_text}`,
      id: null,
      category: t.category as ItemCategory,
      text: t.item_text,
      sortOrder: t.sort_order,
      weekTicked: false,
    }));
  }

  items.sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) || a.sortOrder - b.sortOrder);
  const staff = await getStaffOptions();

  return {
    today,
    date,
    room: roomOf(room),
    rooms: rooms.map(roomOf),
    schemaReady: ready,
    checkId: c?.id ?? null,
    items,
    day,
    state: dayStateOf(
      day ? { signed_off: day.signedOff, staff_id: day.staffId, completed_time: day.completedTime, saved_at: day.savedAt, items_checked: day.itemsChecked, notes: day.notes } : null,
      date,
      today
    ),
    hazards,
    hazardsScope: ready ? "day" : "week",
    staff,
    hasPhoto: Boolean(c?.evidence_id),
    weekSignedOff: Boolean(c?.week_signed_off),
  };
}

// ---------------------------------------------------------------------------
// A room's week (the weekly chart)
// ---------------------------------------------------------------------------

export type WeekDay = { date: string; state: DayState; staffName: string | null; completedTime: string | null; href: string };

export type WeeklyChartData = {
  today: string;
  schemaReady: boolean;
  checkId: string;
  room: HsRoom;
  weekStart: string;
  friday: string;
  days: WeekDay[];
  hazards: HazardView[];
  signoff: { signedOff: boolean; byId: string | null; byName: string | null; at: string | null; notes: string | null };
  staff: StaffOption[];
};

export async function getWeeklyChart(checkId: string): Promise<WeeklyChartData | null> {
  const supabase = createClient();
  const { data: check } = await supabase.from("hazard_checks").select("*").eq("id", checkId).maybeSingle();
  const c = check as any;
  if (!c) return null;
  const ready = await healthSafetySchemaReady();
  const today = nzToday();
  const [{ data: room }, { data: dayRows }, { data: hazardRows }, staff] = await Promise.all([
    supabase.from("roster_rooms").select("id, name, color").eq("id", c.room_id).maybeSingle(),
    supabase.from("hazard_check_daily_signoffs").select("*").eq("check_id", checkId),
    supabase.from("hazard_log_entries").select("*").eq("check_id", checkId).order("created_at", { ascending: true }),
    getStaffOptions(),
  ]);
  const rows = (dayRows ?? []) as any[];
  const names = await staffNames([...rows.map((r) => r.staff_id), c.week_signed_off_by]);
  const r = (room ?? { id: c.room_id, name: "Unknown room", color: "charcoal" }) as any;
  const days: WeekDay[] = weekDates(c.week_start_date).map((date) => {
    const row = rows.find((x) => x.check_date === date) ?? null;
    return {
      date,
      state: dayStateOf(row, date, today),
      staffName: row?.staff_id ? names.get(row.staff_id) ?? null : null,
      completedTime: row?.completed_time ?? null,
      href: dayHref(c.room_id, date),
    };
  });
  return {
    today,
    schemaReady: ready,
    checkId,
    room: roomOf(r),
    weekStart: c.week_start_date,
    friday: fridayOf(c.week_start_date),
    days,
    hazards: await mapHazards((hazardRows ?? []) as any[]),
    signoff: {
      signedOff: Boolean(c.week_signed_off),
      byId: c.week_signed_off_by ?? null,
      byName: c.week_signed_off_by ? names.get(c.week_signed_off_by) ?? null : null,
      at: c.week_signed_off_at ?? null,
      notes: c.week_signoff_notes ?? null,
    },
    staff,
  };
}

// ---------------------------------------------------------------------------
// Hazard register
// ---------------------------------------------------------------------------

export async function getHazardRegisterView(filters: { status: "open" | "resolved" | "all"; risk: RiskLevel | null }): Promise<{
  hazards: HazardView[];
  counts: { open: number; resolved: number; all: number };
  schemaReady: boolean;
  today: string;
}> {
  const supabase = createClient();
  const { data } = await supabase.from("hazard_log_entries").select("*").order("created_at", { ascending: false });
  const all = await mapHazards((data ?? []) as any[]);
  const byRisk = filters.risk ? all.filter((h) => h.risk === filters.risk) : all;
  const open = byRisk.filter((h) => !h.resolved);
  const resolved = byRisk.filter((h) => h.resolved);
  const hazards = filters.status === "open" ? sortOpenHazards(open) : filters.status === "resolved" ? resolved : [...sortOpenHazards(open), ...resolved];
  return {
    hazards,
    counts: { open: open.length, resolved: resolved.length, all: byRisk.length },
    schemaReady: await healthSafetySchemaReady(),
    today: nzToday(),
  };
}

/** True when a date is a weekday the centre records checks for. */
export function isCheckDay(date: string): boolean {
  return isWeekday(date);
}
