import "server-only";
// AI writing (0112): the centre's settings, staff signatures and what AI
// help has cost this month. Before 0112 is run, the defaults come back with
// ready: false and nothing can be saved or used.
import { createClient } from "@/lib/supabase/server";
import { AI_WRITING_DEFAULTS, normalizeAiSettings, nzMonthStart, type AiWritingSettings } from "@/lib/ai/writing-rules";

type Client = ReturnType<typeof createClient>;

export async function getAiWritingSettings(client?: Client): Promise<AiWritingSettings> {
  const supabase = client ?? createClient();
  const { data, error } = await (supabase.from("ai_writing_settings") as any).select("*").eq("id", true).maybeSingle();
  if (error) return AI_WRITING_DEFAULTS;
  if (!data) return { ...AI_WRITING_DEFAULTS, ready: true };
  return normalizeAiSettings(
    {
      enabled: data.enabled,
      model: data.model,
      monthlyCapUsd: data.monthly_cap_usd == null ? undefined : Number(data.monthly_cap_usd),
      tone: data.tone,
      greeting: data.greeting,
      signOff: data.sign_off,
      length: data.length,
      useTeReo: data.use_te_reo,
      rules: data.rules,
      knowledge: data.knowledge,
      updatedAt: data.updated_at,
    },
    true
  );
}

export type StaffSignature = { staffId: string; name: string; signature: string | null };

/** Active staff, each with their saved sign-off (if any). */
export async function getStaffSignatures(client?: Client): Promise<{ ready: boolean; staff: StaffSignature[] }> {
  const supabase = client ?? createClient();
  const [{ data: staff }, sig] = await Promise.all([
    supabase.from("staff").select("id, full_name, status").eq("status", "active").order("full_name"),
    (supabase.from("email_signatures") as any).select("staff_id, signature"),
  ]);
  const byStaff = new Map<string, string>(((sig.data ?? []) as Array<{ staff_id: string; signature: string }>).map((s) => [s.staff_id, s.signature]));
  return {
    ready: !sig.error,
    staff: ((staff ?? []) as Array<{ id: string; full_name: string }>).map((s) => ({ staffId: s.id, name: s.full_name, signature: byStaff.get(s.id) ?? null })),
  };
}

export async function getSignatureFor(staffId: string | null | undefined, client?: Client): Promise<string | null> {
  if (!staffId) return null;
  const { data, error } = await ((client ?? createClient()).from("email_signatures") as any).select("signature").eq("staff_id", staffId).maybeSingle();
  return error ? null : ((data as { signature?: string } | null)?.signature ?? null);
}

export type AiUsageSummary = {
  ready: boolean;
  monthStart: string;
  spentUsd: number;
  requests: number;
  byFeature: Array<{ feature: string; requests: number; costUsd: number }>;
  overCap: number;
};

/** This New Zealand month's AI requests and estimated cost. */
export async function getAiUsageThisMonth(now: Date = new Date(), client?: Client): Promise<AiUsageSummary> {
  const start = nzMonthStart(now);
  const { data, error } = await ((client ?? createClient()).from("ai_usage") as any)
    .select("feature, estimated_cost_usd, outcome")
    .gte("created_at", start.toISOString())
    .limit(10000);
  const rows = (error ? [] : data ?? []) as Array<{ feature: string; estimated_cost_usd: number | string; outcome: string }>;
  const feat = new Map<string, { requests: number; costUsd: number }>();
  let spent = 0;
  let requests = 0;
  let overCap = 0;
  for (const r of rows) {
    if (r.outcome === "over_cap") {
      overCap += 1;
      continue;
    }
    const cost = Number(r.estimated_cost_usd) || 0;
    spent += cost;
    requests += 1;
    const f = feat.get(r.feature) ?? { requests: 0, costUsd: 0 };
    f.requests += 1;
    f.costUsd += cost;
    feat.set(r.feature, f);
  }
  return {
    ready: !error,
    monthStart: start.toISOString(),
    spentUsd: Math.round(spent * 1_000_000) / 1_000_000,
    requests,
    byFeature: Array.from(feat.entries()).map(([feature, v]) => ({ feature, ...v })).sort((a, b) => b.costUsd - a.costUsd),
    overCap,
  };
}
