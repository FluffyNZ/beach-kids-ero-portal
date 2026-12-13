import "server-only";
// The centre's billing details: what goes on every invoice (FamilyBoost
// needs the provider's name, address, licence and GST numbers), the bank
// account families pay into, and whether card payments are switched on.
// Stored in billing_settings (migration 0101). Before that update is run,
// the details Earlydesk already used are returned and nothing can be saved.
import { createClient } from "@/lib/supabase/server";
import { ADMIN_PHONE, BANK_ACCOUNT_NAME, BANK_ACCOUNT_NUMBER } from "@/lib/email/invoice-email";

export type BillingSettings = {
  /** False until migration 0101 has been run. */
  ready: boolean;
  centreName: string;
  address: string | null;
  licenceNumber: string | null;
  gstRegistered: boolean | null;
  gstNumber: string | null;
  email: string | null;
  phone: string;
  bankAccountName: string;
  bankAccountNumber: string;
  /** The centre asked for card payments. They stay off until Stripe is connected and tested. */
  cardPaymentsEnabled: boolean;
  updatedAt: string | null;
};

type Client = ReturnType<typeof createClient>;

export const BILLING_DEFAULTS: BillingSettings = {
  ready: false,
  centreName: BANK_ACCOUNT_NAME,
  // From the approved invoice design. Confirm against the licence in Settings.
  address: "4 Elliott Street, Waihi 3610",
  // Given by Ethan on 13 Dec 2026 (both are public business details that
  // must be printed on invoices for FamilyBoost). Change them in Settings.
  licenceNumber: "47270",
  gstRegistered: true,
  gstNumber: "117-557-081",
  email: "info@beachkids.co.nz",
  phone: ADMIN_PHONE,
  bankAccountName: BANK_ACCOUNT_NAME,
  bankAccountNumber: BANK_ACCOUNT_NUMBER,
  cardPaymentsEnabled: false,
  updatedAt: null,
};

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

export async function getBillingSettings(client?: Client): Promise<BillingSettings> {
  const supabase = client ?? createClient();
  const { data, error } = await (supabase.from("billing_settings") as any).select("*").eq("id", true).maybeSingle();
  if (error) return BILLING_DEFAULTS;
  if (!data) return { ...BILLING_DEFAULTS, ready: true };
  return {
    ready: true,
    centreName: text(data.centre_name) ?? BILLING_DEFAULTS.centreName,
    address: text(data.service_address),
    licenceNumber: text(data.ece_licence_number),
    gstRegistered: typeof data.gst_registered === "boolean" ? data.gst_registered : null,
    gstNumber: data.gst_registered === true ? text(data.gst_number) : null,
    email: text(data.contact_email),
    phone: text(data.contact_phone) ?? BILLING_DEFAULTS.phone,
    bankAccountName: text(data.bank_account_name) ?? BILLING_DEFAULTS.bankAccountName,
    bankAccountNumber: text(data.bank_account_number) ?? BILLING_DEFAULTS.bankAccountNumber,
    cardPaymentsEnabled: data.card_payments_enabled === true,
    updatedAt: data.updated_at ?? null,
  };
}

/** Card payments are only ever offered once the Stripe connection has been
 * built, tested and switched on. Until then this is always false, whatever
 * the setting says, so no email or page can show a card button. */
export function cardPaymentsLive(_settings: BillingSettings): boolean {
  return false;
}
