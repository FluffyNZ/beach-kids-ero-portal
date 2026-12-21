import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { CalendarBooking } from "@/lib/first-aid/booking";

// The "Add to calendar" link in a first aid booking email. Asked as a
// signed-out visitor (no cookie, no session, no service key) through the one
// function such a visitor may run (first_aid_calendar, 0152), so it can only
// ever see the course, provider, venue and times of a booking this link's
// person is still on. Never throws.
export async function calendarBookingFor(token: string): Promise<CalendarBooking | null> {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  try {
    const supabase = createSupabaseClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      global: { fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, cache: "no-store" }) },
    });
    const { data, error } = await supabase.rpc("first_aid_calendar", { p_token: token });
    if (error || !data || typeof data !== "object") return null;
    const r = data as Record<string, unknown>;
    const s = (v: unknown) => (typeof v === "string" ? v : "");
    const course = r.course === "full" ? "full" : r.course === "recertification" ? "recertification" : null;
    if (!course || !s(r.id) || !/^\d{4}-\d{2}-\d{2}/.test(s(r.date)) || !/^\d{2}:\d{2}$/.test(s(r.start)) || !/^\d{2}:\d{2}$/.test(s(r.end))) return null;
    return { id: s(r.id), version: Number(r.version) || 1, provider: s(r.provider), course, date: s(r.date).slice(0, 10), start: s(r.start), end: s(r.end), venue: s(r.venue), updatedAt: s(r.updatedAt) };
  } catch {
    return null;
  }
}
