import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isManagementLogin } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";
import { newFamilyRows, type NewFamilyChild, type NewFamilyRow, type NewFamilyWelcome, type WelcomeChoice, WELCOME_WORK_ACTION, WELCOME_WORK_LABEL } from "@/lib/onboarding/new-families";

// Who needs a welcome email, read fresh from the records for Home's "New
// families", the Welcome email chooser and Coming up. Manager and admin
// logins only; nothing is read for anyone else. Read-only: nothing here
// creates a draft or sends anything.

export type WelcomeWork =
  | { state: "hidden" }
  | { state: "ready"; today: string; attention: NewFamilyRow[]; recent: NewFamilyRow[]; choices: WelcomeChoice[] };

const emailOk = (e: unknown) => typeof e === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

export async function getWelcomeWork(opts: { choices?: boolean } = {}): Promise<WelcomeWork> {
  if (!(await isManagementLogin())) return { state: "hidden" };
  const db = createClient() as any;
  const today = nzTodayDateString();
  const [kidsRes, emailsRes, roomsRes] = await Promise.all([
    db.from("children").select("id, full_name, preferred_name, status, start_date, room_id, bill_payer_id").is("archived_at", null),
    db.from("family_onboarding_emails").select("id, bill_payer_id, status, sent_at, updated_at").eq("step", "enrolment_confirmed").neq("status", "cancelled"),
    db.from("roster_rooms").select("id, name"),
  ]);
  // Before the welcome email update (0141) there is nothing to show.
  if (emailsRes.error) return { state: "hidden" };
  if (kidsRes.error) return { state: "hidden" };
  const rooms = new Map(((roomsRes.data ?? []) as any[]).map((r) => [r.id, r.name as string]));
  const emails = (emailsRes.data ?? []) as any[];
  const emailIds = emails.map((e) => e.id);
  const linkRes = emailIds.length ? await db.from("family_onboarding_email_children").select("onboarding_email_id, child_id, active").in("onboarding_email_id", emailIds) : { data: [] };
  const links = (linkRes.data ?? []) as Array<{ onboarding_email_id: string; child_id: string; active: boolean }>;
  const welcomes: NewFamilyWelcome[] = emails.map((e) => ({
    id: e.id, familyId: e.bill_payer_id, status: e.status, sentAt: e.sent_at ?? null, updatedAt: e.updated_at ?? null,
    childIds: links.filter((l) => l.onboarding_email_id === e.id && (l.active || e.status === "sent")).map((l) => l.child_id),
  }));
  const allKids = (kidsRes.data ?? []) as any[];
  const inWelcome = new Set(welcomes.flatMap((w) => w.childIds));
  // Current children, plus anyone a welcome mentions.
  const kids = allKids.filter((k) => k.status === "active" || inWelcome.has(k.id));
  const children: NewFamilyChild[] = kids.map((k) => ({ id: k.id, name: (k.preferred_name as string | null)?.trim() || k.full_name, status: k.status, startDate: k.start_date ?? null, roomName: k.room_id ? rooms.get(k.room_id) ?? null : null, familyId: k.bill_payer_id ?? null }));
  const familyIds = Array.from(new Set(children.map((c) => c.familyId).filter((id): id is string => Boolean(id))));
  const childIds = children.map((c) => c.id);
  const [famRes, contactRes] = await Promise.all([
    familyIds.length ? db.from("bill_payers").select("id, full_name").in("id", familyIds) : Promise.resolve({ data: [] }),
    childIds.length ? db.from("child_contacts").select("child_id, full_name, email, is_parent_guardian, forbidden_access").in("child_id", childIds).eq("is_parent_guardian", true) : Promise.resolve({ data: [] }),
  ]);
  const families: Record<string, { name: string }> = Object.fromEntries(((famRes.data ?? []) as any[]).map((f) => [f.id, { name: f.full_name as string }]));
  const guardians: Record<string, { names: string[]; reachable: number }> = {};
  for (const c of (contactRes.data ?? []) as any[]) {
    const g = (guardians[c.child_id] ??= { names: [], reachable: 0 });
    if (c.forbidden_access) continue;
    g.names.push(c.full_name);
    if (emailOk(c.email)) g.reachable += 1;
  }
  const { attention, recent } = newFamilyRows({ today, children, welcomes, families, guardians });

  let choices: WelcomeChoice[] = [];
  if (opts.choices) {
    const rowFor = new Map<string, NewFamilyRow>();
    // The most pressing row for each family decides what its button says.
    for (const r of [...recent, ...attention]) if (r.familyId) rowFor.set(r.familyId, r);
    choices = familyIds
      .map((familyId): WelcomeChoice | null => {
        const mine = children.filter((c) => c.familyId === familyId && c.status === "active");
        if (!mine.length) return null;
        const r = rowFor.get(familyId) ?? null;
        const people = Array.from(new Set([families[familyId]?.name, ...mine.flatMap((c) => guardians[c.id]?.names ?? [])].filter((n): n is string => Boolean(n))));
        return {
          familyId, familyName: families[familyId]?.name ?? "Family account",
          children: mine.map((c) => ({ id: c.id, name: c.name, roomName: c.roomName, startDate: c.startDate, current: true })).sort((a, b) => a.name.localeCompare(b.name)),
          people,
          status: r?.status ?? null, statusLabel: r ? WELCOME_WORK_LABEL[r.status] : null,
          // A family that's missing something still opens the preparation screen, which names it and links to the fix.
          actionLabel: r ? (r.status === "missing" ? WELCOME_WORK_ACTION.pending : WELCOME_WORK_ACTION[r.status]) : WELCOME_WORK_ACTION.pending,
          href: r && r.emailId ? r.href : `/children/welcome?family=${familyId}`,
        };
      })
      .filter((c): c is WelcomeChoice => Boolean(c))
      .sort((a, b) => a.familyName.localeCompare(b.familyName));
  }
  return { state: "ready", today, attention, recent, choices };
}

/** For Coming up: the welcome (draft, part-sent or sent) each of these children is already in. */
export async function getWelcomeByChild(childIds: string[]): Promise<Map<string, { id: string; status: string }> | null> {
  const out = new Map<string, { id: string; status: string }>();
  if (!childIds.length) return out;
  if (!(await isManagementLogin())) return null;
  const db = createClient() as any;
  const { data: links, error } = await db.from("family_onboarding_email_children").select("onboarding_email_id, child_id, active").in("child_id", childIds).eq("step", "enrolment_confirmed");
  if (error) return null;
  const ids = Array.from(new Set(((links ?? []) as any[]).map((l) => l.onboarding_email_id)));
  if (!ids.length) return out;
  const { data: emails, error: e2 } = await db.from("family_onboarding_emails").select("id, status, created_at").in("id", ids).neq("status", "cancelled").order("created_at", { ascending: true });
  if (e2) return null;
  for (const e of (emails ?? []) as any[]) for (const l of (links ?? []) as any[]) if (l.onboarding_email_id === e.id && (l.active || e.status === "sent")) out.set(l.child_id, { id: e.id, status: e.status });
  return out;
}
