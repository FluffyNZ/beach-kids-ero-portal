import "server-only";
// A family's fee agreements at a glance (p210): each current child's
// agreement as it stands for a usual week, worked out by the same fee
// calculation as everywhere else. Read-only: the agreement itself is
// changed on the child's profile, where it lives.
import { loadFeeInputs, type FeeChildInfo } from "@/lib/data/fee-agreements";
import { calculateFee } from "@/lib/fees/agreement";
import { createClient } from "@/lib/supabase/server";
import { mondayOfDateString, nzTodayDateString } from "@/lib/utils";

export type FamilyChildAgreement = {
  childId: string;
  childName: string;
  basis: "hourly" | "fixed";
  hourlyRate: number;
  bookedHours: number;
  eceHours: number;
  /** confirmed: signed hours on file · not_using · suggested: only a suggestion, not confirmed · none: doesn't apply. */
  ece: "confirmed" | "not_using" | "suggested" | "none";
  winzOnFile: number;
  siblingDiscount: number;
  otherDiscounts: number;
  feeTotal: number | null;
  /** The family's share in a usual week; null when it can't be worked out yet. */
  usual: number | null;
  status: "ok" | "estimate" | "needs_checking";
  problems: string[];
};

export type FamilyFees = {
  children: FamilyChildAgreement[];
  /** The usual weekly family fee; null when any child's fee can't be worked out. */
  usualWeekly: number | null;
  /** Includes a fee that rests on an unconfirmed 20 Hours ECE suggestion. */
  estimate: boolean;
  ok: boolean;
};

export async function getFamilyFees(billPayerId: string): Promise<FamilyFees> {
  const supabase = createClient();
  const week = mondayOfDateString(nzTodayDateString());
  try {
    const { data, error } = await supabase.from("children").select("id, full_name, status, start_date, date_of_birth, age_years, age_months, age_as_of, special_weekly_override, hourly_rate").eq("bill_payer_id", billPayerId).eq("status", "active").order("full_name");
    if (error) return { children: [], usualWeekly: null, estimate: false, ok: false };
    const kids = (data ?? []) as any[];
    const infos: FeeChildInfo[] = kids.map((k) => ({ id: k.id, start_date: k.start_date ?? null, date_of_birth: k.date_of_birth ?? null, age_years: k.age_years ?? null, age_months: k.age_months ?? null, age_as_of: k.age_as_of ?? null, sibling_discount_eligible: kids.length > 1, special_weekly_override: k.special_weekly_override ?? null, hourly_rate: k.hourly_rate ?? null }));
    const inputs = await loadFeeInputs(infos, week, supabase);
    const children: FamilyChildAgreement[] = kids.map((k) => {
      const ci = inputs.byChild.get(k.id);
      const calc = ci ? calculateFee(ci.agreement, ci.booking, ci.ctx, "usual") : null;
      const ece: FamilyChildAgreement["ece"] = !calc ? "none" : calc.eceSource === "confirmed" ? "confirmed" : calc.eceSource === "not_using" ? "not_using" : calc.eceSource === "suggested" || calc.eceSource === "unknown_age" ? "suggested" : "none";
      return {
        childId: k.id,
        childName: k.full_name,
        basis: calc?.feeType ?? "hourly",
        hourlyRate: calc?.hourlyRate ?? 0,
        bookedHours: calc?.bookedHours ?? 0,
        eceHours: calc?.fundedHours ?? 0,
        ece,
        winzOnFile: calc?.winz ?? 0,
        siblingDiscount: calc?.siblingDiscount ?? 0,
        otherDiscounts: calc?.agreementDiscount ?? 0,
        feeTotal: calc?.feeTotal ?? null,
        usual: calc?.parentPays ?? null,
        status: calc?.status ?? "needs_checking",
        problems: calc?.problems ?? ["The fee couldn't be worked out."],
      };
    });
    const unknown = children.some((c) => c.usual === null);
    return { children, usualWeekly: unknown ? null : Math.round(children.reduce((s, c) => s + (c.usual ?? 0), 0) * 100) / 100, estimate: children.some((c) => c.status === "estimate"), ok: true };
  } catch {
    return { children: [], usualWeekly: null, estimate: false, ok: false };
  }
}
