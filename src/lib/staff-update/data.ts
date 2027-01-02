import "server-only";
// Reading the staff update (0167). Each read is one function in the database
// that returns only what this login may see.
import { createClient } from "@/lib/supabase/server";
import type { EditionData, HomeData, MyData, MyEdition, MyReviewPage, Occasion, PolicyTeamReview, ReportData, RoundView, SignOff } from "./types";

export type Read<T> = { kind: "ok"; data: T } | { kind: "setup" } | { kind: "failed" } | { kind: "missing" };

/** True before migration 0167 has been run: say so plainly, rather than show an empty page. */
export const suMissing = (e: { code?: string; message?: string } | null | undefined) => Boolean(e) && (e!.code === "PGRST202" || e!.code === "42883" || e!.code === "42P01" || /su_\w+.*(schema cache|does not exist)|could not find the function/i.test(e!.message ?? ""));

async function read<T>(fn: string, args: Record<string, unknown> = {}): Promise<Read<T>> {
  try {
    const { data, error } = await (createClient() as any).rpc(fn, args);
    if (error) return suMissing(error) ? { kind: "setup" } : { kind: "failed" };
    return data ? { kind: "ok", data: data as T } : { kind: "missing" };
  } catch {
    return { kind: "failed" };
  }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const byId = async <T,>(fn: string, key: string, id: string): Promise<Read<T>> => (UUID.test(id) ? read<T>(fn, { [key]: id }) : { kind: "missing" });

export const getStaffUpdateHome = () => read<HomeData>("su_home");
export const getEdition = (id: string) => byId<EditionData>("su_edition", "p_id", id);
export const getReport = (id: string) => byId<ReportData>("su_report", "p_id", id);
export const getRound = (id: string) => byId<RoundView>("su_round_view", "p_id", id);
export const getSignOff = (id: string) => byId<SignOff>("su_signoff", "p_round", id);
export const getOccasions = () => read<Occasion[]>("su_occasion_list");
export const getPolicyTeamReviews = async (policyId: string): Promise<PolicyTeamReview[]> => {
  const r = await byId<PolicyTeamReview[]>("su_policy", "p_policy", policyId);
  return r.kind === "ok" ? r.data : [];
};
export const getMyUpdates = () => read<MyData>("su_my");
export const getMyEdition = (id: string) => byId<MyEdition>("su_my_edition", "p_id", id);
export const getMyReview = (id: string) => byId<MyReviewPage>("su_my_review", "p_id", id);

export type PolicyChoice = { id: string; title: string; nextReviewDate: string | null; versions: Array<{ id: string; number: number; status: "draft" | "approved"; current: boolean; changeSummary: string | null }> };
/** Policies and the versions staff could be asked to read: the approved copy and a newer draft. Changes nothing in the register. */
export async function getPolicyChoices(): Promise<PolicyChoice[] | null> {
  const db = createClient();
  const [p, v] = await Promise.all([db.from("policies").select("id, title, next_review_date, current_version_id").eq("status", "active").order("title", { ascending: true }), db.from("policy_versions").select("id, policy_id, version_number, status, change_summary")]);
  if (p.error || v.error) return null;
  return ((p.data ?? []) as any[]).map((x) => {
    const mine = ((v.data ?? []) as any[]).filter((y) => y.policy_id === x.id).sort((a, b) => b.version_number - a.version_number);
    const use = mine.filter((y, i) => y.id === x.current_version_id || (i === 0 && y.status === "draft"));
    return { id: x.id, title: x.title, nextReviewDate: x.next_review_date ?? null, versions: use.map((y) => ({ id: y.id, number: y.version_number, status: y.status, current: y.id === x.current_version_id, changeSummary: y.change_summary ?? null })) };
  });
}
