import "server-only";
import { preferencesFromRow, type FamilyBillingPreferences } from "@/lib/billing/preferences";

/** A family's saved Billing & payment settings, or null when none are saved (or before 0103 is run). */
export async function getFamilyBillingPreferences(client: any, billPayerId: string): Promise<FamilyBillingPreferences | null> {
  const { data, error } = await client.from("family_billing_preferences").select("*").eq("bill_payer_id", billPayerId).maybeSingle();
  if (error || !data) return null;
  return preferencesFromRow(data);
}

/** Is the 0103 update in place? (The settings panel says so if not.) */
export async function billingPreferencesReady(client: any): Promise<boolean> {
  const { error } = await client.from("family_billing_preferences").select("bill_payer_id").limit(1);
  return !error;
}
