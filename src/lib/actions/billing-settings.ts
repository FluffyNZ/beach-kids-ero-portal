"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, managementOnly } from "@/lib/data/profiles";
import { getBillingSettings } from "@/lib/invoices/billing-settings";

export type BillingSettingsInput = {
  centreName: string;
  address: string;
  licenceNumber: string;
  gstRegistered: "yes" | "no" | "unset";
  gstNumber: string;
  email: string;
  phone: string;
  bankAccountName: string;
  bankAccountNumber: string;
  cardPaymentsEnabled: boolean;
};

export type SaveResult = { ok: true } | { ok: false; error: string };

const ADMIN_ONLY = "Only an admin login can change invoice and payment details.";
const NOT_READY = "The billing settings update (0101) hasn't been run in Supabase yet. Nothing was saved.";

/** Saves the centre's billing details. They appear on every invoice email, PDF and payment page from then on; invoices already sent keep what they were sent with. */
export async function saveBillingSettings(input: BillingSettingsInput): Promise<SaveResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  // These include the bank account families are told to pay into.
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin") return { ok: false, error: ADMIN_ONLY };
  const current = await getBillingSettings();
  if (!current.ready) return { ok: false, error: NOT_READY };

  const t = (s: string, max: number) => s.trim().slice(0, max);
  const centreName = t(input.centreName, 120);
  const bankName = t(input.bankAccountName, 120);
  const digits = input.bankAccountNumber.replace(/\D/g, "");
  const gst = input.gstNumber.replace(/[^0-9-]/g, "");
  const email = t(input.email, 200);
  if (!centreName) return { ok: false, error: "Enter the centre name as it should appear on invoices." };
  if (!bankName) return { ok: false, error: "Enter the bank account name exactly as the bank has it." };
  if (digits.length < 15 || digits.length > 16) return { ok: false, error: "Enter the full bank account number, including the suffix (15 or 16 digits)." };
  if (/^0+$/.test(digits)) return { ok: false, error: "That bank account number isn't a real one." };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "That email address doesn't look right." };
  if (input.gstRegistered === "yes" && gst.replace(/\D/g, "").length < 8) return { ok: false, error: "Enter the GST number (8 or 9 digits), or choose that the centre isn't GST registered." };

  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  const { error } = await (supabase.from("billing_settings") as any).upsert(
    {
      id: true,
      centre_name: centreName,
      service_address: t(input.address, 200) || null,
      ece_licence_number: t(input.licenceNumber, 40) || null,
      gst_registered: input.gstRegistered === "unset" ? null : input.gstRegistered === "yes",
      gst_number: input.gstRegistered === "yes" ? gst : null,
      contact_email: email || null,
      contact_phone: t(input.phone, 40) || null,
      bank_account_name: bankName,
      bank_account_number: digits,
      card_payments_enabled: input.cardPaymentsEnabled === true,
      updated_at: new Date().toISOString(),
      updated_by: auth?.user?.id ?? null,
    },
    { onConflict: "id" }
  );
  if (error) return { ok: false, error: `Couldn't save: ${error.message}` };
  revalidatePath("/settings");
  revalidatePath("/finances/invoices");
  return { ok: true };
}

/** Notes that a family pays by automatic payment (or no longer does). Only changes how their invoice email is worded. */
export async function setFamilyAutomaticPayment(billPayerId: string, on: boolean): Promise<SaveResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const supabase = createClient();
  const { error } = await (supabase.from("bill_payers") as any).update({ pays_by_automatic_payment: on }).eq("id", billPayerId);
  if (error) return { ok: false, error: error.code === "42703" || /pays_by_automatic_payment/.test(error.message) ? NOT_READY : `Couldn't save: ${error.message}` };
  revalidatePath(`/finances/clients/${billPayerId}`);
  revalidatePath("/finances/invoices");
  return { ok: true };
}
