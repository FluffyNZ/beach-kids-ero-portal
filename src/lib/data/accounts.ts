import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile } from "@/lib/data/profiles";
import { accessRole } from "@/lib/access";
import type { AccountView, StaffOption } from "@/lib/accounts";

// Who can sign in, for Settings → Users & access.
//
// Everything here is read with the signed-in person's own access — an admin
// or manager can already see the accounts and the staff list. The one thing
// that needs more is "when did they last sign in", which only an admin is
// shown and which is read with the service key after checking they ARE an
// admin.

export type AccountsData = {
  accounts: AccountView[];
  staff: StaffOption[];
  /** Only an admin can add or change logins. */
  canManage: boolean;
  /**
   * ready      — logins can be added and changed.
   * needs_update — the database update for staff logins (0095 + 0096) hasn't been run.
   * needs_key  — the server's service key isn't set, so accounts can't be created.
   */
  state: "ready" | "needs_update" | "needs_key";
};

function missing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "42703" || error.code === "PGRST205" || error.code === "PGRST204" || /does not exist|schema cache/i.test(error.message ?? "");
}

export async function getAccountsData(): Promise<AccountsData | null> {
  const me = await getCurrentProfile();
  if (!me) return null;
  const canManage = me.role === "admin";
  const supabase = createClient();

  const full = await supabase.from("profiles").select("id, full_name, email, role, staff_id, active").order("full_name", { ascending: true });
  const updated = !missing(full.error);
  const allRows = updated ? full.data : (await supabase.from("profiles").select("id, full_name, email, role").order("full_name", { ascending: true })).data;
  // Family logins (whānau) are managed in Settings → Families, never here.
  const rows = ((allRows ?? []) as any[]).filter((p) => p.role !== "whanau");

  const { data: staffRows } = await supabase.from("staff").select("id, full_name, email, status").order("full_name", { ascending: true });
  const staff: StaffOption[] = ((staffRows ?? []) as Array<{ id: string; full_name: string; email: string | null; status: string }>).map((s) => ({
    id: s.id,
    name: s.full_name,
    email: s.email?.trim() || null,
    current: s.status === "active",
  }));
  const staffName = new Map(staff.map((s): [string, string] => [s.id, s.name]));

  const hasKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const lastSignIn = new Map<string, string | null>();
  let knowSignIns = false;
  if (canManage && hasKey) {
    try {
      const { data, error } = await createAdminClient().auth.admin.listUsers({ page: 1, perPage: 500 });
      if (!error) {
        knowSignIns = true;
        ((data?.users ?? []) as Array<{ id: string; last_sign_in_at?: string | null }>).forEach((u) => lastSignIn.set(u.id, u.last_sign_in_at ?? null));
      }
    } catch {
      // Not knowing the last sign-in doesn't stop anything else here.
    }
  }

  const accounts: AccountView[] = ((rows ?? []) as Array<Record<string, any>>).map((p) => ({
    id: p.id,
    name: p.full_name,
    email: p.email,
    role: accessRole(p.role),
    staffId: p.staff_id ?? null,
    staffName: p.staff_id ? staffName.get(p.staff_id) ?? null : null,
    active: p.active !== false,
    isYou: p.id === me.id,
    ...(knowSignIns ? { lastSignIn: lastSignIn.get(p.id) ?? null } : {}),
  }));

  return { accounts, staff, canManage, state: !updated ? "needs_update" : !hasKey ? "needs_key" : "ready" };
}
