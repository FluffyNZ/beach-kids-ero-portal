"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type SettingsResult = { ok: true } | { ok: false; error: string };

async function currentUserId(): Promise<string | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

// ---------------------------------------------------------------------------
// My account — only ever changes the signed-in user's own profile row.
// ---------------------------------------------------------------------------

export async function updateMyName(fullName: string): Promise<SettingsResult> {
  const userId = await currentUserId();
  if (!userId) return { ok: false, error: "Please sign in again." };
  const name = (fullName ?? "").replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, error: "Enter your name." };
  if (name.length > 100) return { ok: false, error: "Keep your name under 100 characters." };

  const supabase = createClient();
  const { data, error } = await (supabase.from("profiles") as any).update({ full_name: name } as any).eq("id", userId).select("id");
  if (error) return { ok: false, error: `Couldn't save your name: ${error.message}` };
  if (!data || data.length === 0) return { ok: false, error: "Couldn't find your account details to update." };

  // The name shows in the sidebar and header on every page.
  revalidatePath("/", "layout");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Centre details — the Christmas closure dates (the same values Marketing
// settings edits). Nothing else on the centre is touched.
// ---------------------------------------------------------------------------

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export async function saveCentreClosure(input: { lastDayOpen: string | null; reopening: string | null }): Promise<SettingsResult> {
  const userId = await currentUserId();
  if (!userId) return { ok: false, error: "Please sign in again." };
  const lastDayOpen = input.lastDayOpen?.trim() || null;
  const reopening = input.reopening?.trim() || null;
  if ((lastDayOpen && !ISO.test(lastDayOpen)) || (reopening && !ISO.test(reopening))) return { ok: false, error: "Choose valid dates." };
  if (Boolean(lastDayOpen) !== Boolean(reopening)) return { ok: false, error: "Enter both dates, or clear both." };
  if (lastDayOpen && reopening && reopening <= lastDayOpen) return { ok: false, error: "The reopening date must be after the last day open." };

  const supabase = createClient();
  const { data, error } = await (supabase.from("marketing_settings") as any)
    .update({ christmas_closure_start: lastDayOpen, christmas_reopening_date: reopening, updated_by: userId } as any)
    .eq("id", "default")
    .select("id");
  if (error) return { ok: false, error: `Couldn't save the closure dates: ${error.message}` };
  if (!data || data.length === 0) return { ok: false, error: "Couldn't save the closure dates. Open Marketing settings once, then try again." };

  revalidatePath("/settings");
  revalidatePath("/calendar");
  revalidatePath("/marketing", "layout");
  return { ok: true };
}

/** The centre's usual opening and closing times (migration 0092). Used for
 * opening and closing duties on the Roster; Calendar reduced hours and
 * part-day closures still override them on their own dates. */
export async function saveCentreHours(input: { opens: string | null; closes: string | null }): Promise<SettingsResult> {
  const userId = await currentUserId();
  if (!userId) return { ok: false, error: "Please sign in again." };
  const TIME = /^\d{2}:\d{2}$/;
  const opens = input.opens?.trim().slice(0, 5) || null;
  const closes = input.closes?.trim().slice(0, 5) || null;
  if ((opens && !TIME.test(opens)) || (closes && !TIME.test(closes))) return { ok: false, error: "Choose valid times." };
  if (Boolean(opens) !== Boolean(closes)) return { ok: false, error: "Enter both times, or clear both." };
  if (opens && closes && closes <= opens) return { ok: false, error: "The closing time must be after the opening time." };

  const supabase = createClient();
  const { data, error } = await (supabase.from("marketing_settings") as any)
    .update({ centre_opens: opens, centre_closes: closes, updated_by: userId } as any)
    .eq("id", "default")
    .select("id");
  if (error) {
    if (/centre_opens|centre_closes/.test(error.message ?? "")) return { ok: false, error: "Opening hours need the latest database update (migration 0092)." };
    return { ok: false, error: `Couldn't save the opening hours: ${error.message}` };
  }
  if (!data || data.length === 0) return { ok: false, error: "Couldn't save the opening hours. Open Marketing settings once, then try again." };

  revalidatePath("/settings");
  revalidatePath("/roster");
  revalidatePath("/roster/leave");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Fees & billing — the centre-wide fee defaults. Same row and columns as
// before; invoices already created keep their own amounts.
// ---------------------------------------------------------------------------

export type FeeDefaultsInput = {
  standardHourlyRate: number;
  siblingDiscountPercent: number; // whole percent, e.g. 10
  eceDailyMaxHours: number;
  eceWeeklyMaxHours: number;
};

export async function saveFeeDefaults(input: FeeDefaultsInput): Promise<SettingsResult> {
  const userId = await currentUserId();
  if (!userId) return { ok: false, error: "Please sign in again." };
  const { standardHourlyRate: rate, siblingDiscountPercent: discount, eceDailyMaxHours: daily, eceWeeklyMaxHours: weekly } = input;
  const finite = [rate, discount, daily, weekly].every((n) => typeof n === "number" && Number.isFinite(n));
  if (!finite) return { ok: false, error: "Fill in every fee setting with a number." };
  if (rate <= 0 || rate > 1000) return { ok: false, error: "The hourly rate must be more than $0." };
  if (Math.abs(rate * 100 - Math.round(rate * 100)) > 1e-6) return { ok: false, error: "Use dollars and cents for the hourly rate." };
  if (discount < 0 || discount > 100) return { ok: false, error: "The sibling discount must be between 0% and 100%." };
  if (daily < 0 || daily > 24) return { ok: false, error: "The daily cap must be between 0 and 24 hours." };
  if (weekly < 0 || weekly > 168) return { ok: false, error: "The weekly cap must be between 0 and 168 hours." };
  if (daily > weekly) return { ok: false, error: "The daily cap can't be more than the weekly cap." };

  const supabase = createClient();
  const { data, error } = await (supabase.from("fee_settings") as any)
    .update({
      standard_hourly_rate: rate,
      sibling_discount_percent: Math.round(discount * 100) / 10000,
      ece_daily_max_hours: daily,
      ece_weekly_max_hours: weekly,
      updated_by: userId,
    } as any)
    .eq("id", true)
    .select("id");
  if (error) return { ok: false, error: `Couldn't save the fee settings: ${error.message}` };
  if (!data || data.length === 0) return { ok: false, error: "Couldn't find the fee settings to update." };

  revalidatePath("/settings");
  revalidatePath("/children", "layout");
  revalidatePath("/finances", "layout");
  return { ok: true };
}
