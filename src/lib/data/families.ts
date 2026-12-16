import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile, getProfilesMap } from "@/lib/data/profiles";

// Settings → Families (whānau access, stage B). Admin only. Read-only here;
// every change goes through lib/actions/families.ts and the 0132 functions.

export type FamilyContactOption = { id: string; name: string; relationship: string | null; email: string | null; guardian: boolean; noAccess: boolean };
export type FamilyLinkView = {
  id: string;
  childId: string;
  contactId: string;
  contactName: string;
  relationship: "guardian" | "caregiver";
  verifiedHow: string;
  verifiedNote: string | null;
  verifiedByName: string | null;
  verifiedAt: string;
  requestedByName: string | null;
  email: string;
  state: "invited" | "active" | "paused" | "ended";
  stateReason: string | null;
  /** family_link_problem(): null = working. */
  problem: string | null;
  profileId: string | null;
  invitation: { sentHow: string; createdAt: string; expiresAt: string; open: boolean } | null;
};
export type FamilyChildView = { id: string; name: string; status: string; roomName: string | null; contacts: FamilyContactOption[]; links: FamilyLinkView[] };
export type FamilyAccountView = { id: string; name: string; email: string; active: boolean; children: string[]; lastSignIn: string | null };
export type FamilyEventView = { at: string; action: string; note: string | null; actorName: string | null; childName: string | null };

export type FamiliesData =
  | { state: "not_authorised" }
  | { state: "needs_update" }
  | {
      state: "ready";
      appEnabled: boolean;
      canSendEmail: boolean;
      hasServiceKey: boolean;
      children: FamilyChildView[];
      accounts: FamilyAccountView[];
      events: FamilyEventView[];
      counts: { links: number; working: number; waiting: number; stopped: number };
    };

export async function getFamiliesData(): Promise<FamiliesData> {
  const me = await getCurrentProfile();
  if (me?.role !== "admin") return { state: "not_authorised" };
  const supabase = createClient() as any;
  const [settingsRes, linksRes, invRes, eventsRes, kidsRes, roomsRes] = await Promise.all([
    supabase.from("family_settings").select("app_enabled").maybeSingle(),
    supabase.from("family_links").select("*").order("created_at"),
    supabase.from("family_invitations").select("link_id, sent_how, created_at, expires_at, used_at, revoked_at").order("created_at", { ascending: false }),
    supabase.from("family_events").select("*").order("at", { ascending: false }).limit(60),
    supabase.from("children").select("id, full_name, preferred_name, status, room_id, archived_at").is("archived_at", null).order("full_name"),
    supabase.from("roster_rooms").select("id, name"),
  ]);
  if (settingsRes.error || linksRes.error) return { state: "needs_update" };
  const links = (linksRes.data ?? []) as any[];
  const kidsWithLinks = new Set(links.filter((l) => l.state !== "ended").map((l) => l.child_id));
  const kids = ((kidsRes.data ?? []) as any[]).filter((k) => k.status === "active" || kidsWithLinks.has(k.id));
  const kidIds = kids.map((k) => k.id);
  const contactsRes = kidIds.length ? await supabase.from("child_contacts").select("id, child_id, full_name, relationship, email, is_parent_guardian, forbidden_access").in("child_id", kidIds) : { data: [] };
  const contacts = (contactsRes.data ?? []) as any[];
  const contactName = new Map(contacts.map((c) => [c.id, c.full_name]));
  const names = await getProfilesMap().catch(() => new Map<string, { full_name: string }>());
  const nameOf = (id: string | null) => (id ? (names as Map<string, { full_name: string }>).get(id)?.full_name ?? null : null);
  const rooms = new Map(((roomsRes.data ?? []) as any[]).map((r) => [r.id, r.name]));

  // The database's own check for each link.
  const problems = new Map<string, string | null>();
  await Promise.all(
    links.map(async (l) => {
      const { data } = await supabase.rpc("family_link_problem", { p_link_id: l.id });
      problems.set(l.id, (data as string | null) ?? null);
    })
  );
  const invites = new Map<string, any>();
  for (const i of (invRes.data ?? []) as any[]) if (!invites.has(i.link_id)) invites.set(i.link_id, i);
  const now = Date.now();

  const linkView = (l: any): FamilyLinkView => {
    const inv = invites.get(l.id);
    return {
      id: l.id,
      childId: l.child_id,
      contactId: l.contact_id,
      contactName: contactName.get(l.contact_id) ?? "A contact no longer on the record",
      relationship: l.relationship,
      verifiedHow: l.verified_how,
      verifiedNote: l.verified_note ?? null,
      verifiedByName: nameOf(l.verified_by),
      verifiedAt: l.verified_at,
      requestedByName: l.requested_by_contact_id ? contactName.get(l.requested_by_contact_id) ?? null : null,
      email: l.contact_email,
      state: l.state,
      stateReason: l.state_reason ?? null,
      problem: problems.get(l.id) ?? null,
      profileId: l.profile_id ?? null,
      invitation: inv ? { sentHow: inv.sent_how, createdAt: inv.created_at, expiresAt: inv.expires_at, open: !inv.used_at && !inv.revoked_at && Date.parse(inv.expires_at) > now } : null,
    };
  };

  const children: FamilyChildView[] = kids.map((k) => ({
    id: k.id,
    name: k.preferred_name ? `${k.preferred_name} (${k.full_name})` : k.full_name,
    status: k.status,
    roomName: k.room_id ? rooms.get(k.room_id) ?? null : null,
    contacts: contacts
      .filter((c) => c.child_id === k.id)
      .map((c) => ({ id: c.id, name: c.full_name, relationship: c.relationship ?? null, email: c.email?.trim() || null, guardian: !!c.is_parent_guardian, noAccess: !!c.forbidden_access }))
      .sort((a, b) => Number(b.guardian) - Number(a.guardian) || a.name.localeCompare(b.name)),
    links: links.filter((l) => l.child_id === k.id && l.state !== "ended").map(linkView),
  }));

  // Family logins: their own list, never in Settings → Users & access.
  const { data: profiles } = await supabase.from("profiles").select("id, full_name, email, active, role").eq("role", "whanau").order("full_name");
  const kidName = new Map(kids.map((k) => [k.id, k.preferred_name || String(k.full_name).split(" ")[0]]));
  const hasServiceKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const lastSignIn = new Map<string, string | null>();
  if (hasServiceKey && (profiles ?? []).length) {
    try {
      const { data } = await createAdminClient().auth.admin.listUsers({ page: 1, perPage: 1000 });
      for (const u of ((data as any)?.users ?? []) as any[]) lastSignIn.set(u.id, u.last_sign_in_at ?? null);
    } catch {
      /* shown as unknown */
    }
  }
  const accounts: FamilyAccountView[] = ((profiles ?? []) as any[]).map((p) => ({
    id: p.id,
    name: p.full_name ?? p.email,
    email: p.email ?? "",
    active: p.active !== false,
    children: links.filter((l) => l.profile_id === p.id && l.state !== "ended").map((l) => kidName.get(l.child_id) ?? "a child"),
    lastSignIn: lastSignIn.get(p.id) ?? null,
  }));

  const allKids = new Map(((kidsRes.data ?? []) as any[]).map((k) => [k.id, k.full_name]));
  const events: FamilyEventView[] = ((eventsRes.data ?? []) as any[]).map((e) => ({
    at: e.at,
    action: e.action,
    note: e.note ?? null,
    actorName: nameOf(e.actor),
    childName: e.child_id ? allKids.get(e.child_id) ?? null : null,
  }));

  const live = links.filter((l) => l.state !== "ended");
  return {
    state: "ready",
    appEnabled: !!settingsRes.data?.app_enabled,
    canSendEmail: Boolean(process.env.RESEND_API_KEY),
    hasServiceKey,
    children,
    accounts,
    events,
    counts: {
      links: live.length,
      working: live.filter((l) => !problems.get(l.id)).length,
      waiting: live.filter((l) => problems.get(l.id) === "invited").length,
      stopped: live.filter((l) => problems.get(l.id) && problems.get(l.id) !== "invited").length,
    },
  };
}
