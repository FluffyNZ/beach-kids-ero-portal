import "server-only";
// Reading fee pauses (0160). One read, used by the fee calculation and by
// every guard, so they can't disagree. If the read fails for any reason
// other than "0160 isn't installed yet", the answer is "unknown" and
// callers hold billing instead of guessing that nothing is paused.
import { createClient } from "@/lib/supabase/server";
import { PAUSE_UNKNOWN, pauseCovering, pauseRowToPause, pausedMessage, type FeePause } from "@/lib/fees/pause";

type Client = ReturnType<typeof createClient>;

export type PauseRead = {
  /** False before the 0160 update: there are no pauses and the feature is off. */
  ready: boolean;
  /** False when the pauses couldn't be read (anything else is unknown). */
  ok: boolean;
  pauses: FeePause[];
  error?: string;
};

export const missingRelation = (error: { code?: string; message?: string } | null | undefined, name: string) =>
  Boolean(error) && (error!.code === "42P01" || error!.code === "PGRST205" || (new RegExp(name).test(error!.message ?? "") && /does not exist|schema cache|could not find/i.test(error!.message ?? "")));

export async function readFeePauses(client?: Client): Promise<PauseRead> {
  try {
    const { data, error } = await ((client ?? createClient()).from("fee_pauses") as any).select("*").order("starts_on", { ascending: true });
    if (error) return missingRelation(error, "fee_pauses") ? { ready: false, ok: true, pauses: [] } : { ready: true, ok: false, pauses: [], error: error.message };
    return { ready: true, ok: true, pauses: ((data ?? []) as any[]).map(pauseRowToPause) };
  } catch (err) {
    return { ready: true, ok: false, pauses: [], error: err instanceof Error ? err.message : String(err) };
  }
}

/** Why nothing can be billed for this week right now (null = billing can go ahead). */
export function billingBlock(read: PauseRead, week: string): string | null {
  if (!read.ok) return PAUSE_UNKNOWN;
  const p = pauseCovering(read.pauses, String(week).slice(0, 10));
  return p ? pausedMessage(p, String(week).slice(0, 10)) : null;
}

export async function weekBillingBlock(week: string, client?: Client): Promise<string | null> {
  return billingBlock(await readFeePauses(client), week);
}
