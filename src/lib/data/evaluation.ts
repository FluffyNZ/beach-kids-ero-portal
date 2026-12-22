import "server-only";
import * as React from "react";
import { createClient } from "@/lib/supabase/server";
import type { IeOk, IeState } from "@/lib/evaluation/types";

// Internal evaluation (0157). One read, ie_state, returns everything the
// signed-in person may see, already filtered by the database. Originals are
// only ever returned to their author and to the leads they were shared with;
// management works from reviewed excerpts, findings and summaries.

const perRequest: <F extends (...args: any[]) => any>(fn: F) => F = (React as any).cache ?? ((fn: any) => fn);

/** True when 0157 hasn't been run: an honest "not set up" rather than an empty page. */
export function ieMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "PGRST202" || error.code === "42883" || error.code === "42P01" || (/ie_state|ie_|could not find the function/i.test(error.message ?? "") && /schema cache|does not exist|could not find/i.test(error.message ?? ""));
}

const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export const getIeState = perRequest(async function getIeState(evaluationId: string | null): Promise<IeState> {
  const id = evaluationId && /^[0-9a-f-]{36}$/i.test(evaluationId) ? evaluationId : null;
  let res: { data: any; error: any };
  try {
    res = await (createClient() as any).rpc("ie_state", { p_eval: id });
  } catch {
    return { kind: "failed" };
  }
  if (res.error) return ieMissing(res.error) ? { kind: "setup" } : { kind: "failed" };
  const d = res.data as any;
  // A failed or odd answer is never treated as "no evidence".
  if (!d || d.ready !== true) return { kind: "failed" };
  if (!d.allowed) return { kind: "denied", reason: d.reason };
  const ok: IeOk = {
    kind: "ok",
    today: String(d.today ?? ""),
    viewer: d.viewer,
    rooms: arr(d.rooms),
    evaluations: arr(d.evaluations),
    evaluation: d.evaluation ?? null,
    leads: arr(d.leads),
    audience: arr(d.audience),
    mine: arr(d.mine),
    contributions: arr(d.contributions),
    gaps: d.gaps ?? null,
    excerpts: arr(d.excerpts),
    korero: arr(d.korero),
    responses: arr(d.responses),
    findings: arr(d.findings),
    actions: arr(d.actions),
    impacts: arr(d.impacts),
    invites: arr(d.invites),
    outputs: arr(d.outputs),
    releases: arr(d.releases),
    history: arr(d.history),
    people: arr(d.people),
    colleagues: arr(d.colleagues),
  };
  return ok;
});

export type IeCalendarItem = { key: string; date: string; time?: string | null; kind: "korero" | "trial_review" | "impact_review"; evaluationId: string; status: string };

/** Hui, trial reviews and follow-ups for the management calendar. Generic
 * titles only; nothing from an example or a note. */
export async function getIeCalendar(from: string, to: string): Promise<IeCalendarItem[]> {
  try {
    const { data, error } = await (createClient() as any).rpc("ie_calendar", { p_from: from, p_to: to });
    if (error) return [];
    return arr<IeCalendarItem>(data);
  } catch {
    return [];
  }
}

export type IeAuditItem = { id: string; evaluationId: string; themeTitle: string; outputVersion: number; content: Record<string, any>; interim: boolean; releasedAt: string; audience: string; releasedBy: string | null };

/** Summaries management released to the Audit Pack, and not withdrawn. */
export async function getIeAuditPack(): Promise<{ ready: boolean; items: IeAuditItem[] }> {
  try {
    const { data, error } = await (createClient() as any).rpc("ie_audit_pack");
    if (error) return { ready: !ieMissing(error), items: [] };
    return { ready: true, items: arr<IeAuditItem>(data) };
  } catch {
    return { ready: false, items: [] };
  }
}
