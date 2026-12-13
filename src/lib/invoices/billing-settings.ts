import "server-only";
// The centre's billing details: what goes on every invoice (FamilyBoost
// needs the provider's name, address, licence and GST numbers), the bank
// account families pay into, and whether card payments are switched on.
// Stored in billing_settings (migration 0101). Before that update is run,
// the details Earlydesk already used are returned and nothing can be saved.
import { createClient } from "@/lib/supabase/server";
import { ADMIN_PHONE, BANK_ACCOUNT_NAME, BANK_ACCOUNT_NUMBER } from "@/lib/email/invoice-email";
import { DEFAULT_CARD_FEE, type CardFeeRate } from "@/lib/invoices/card-fee";
import { stripeConfig, type StripeConfig } from "@/lib/stripe/config";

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
  /** The centre has switched card payments on for families. Only takes effect with live Stripe keys. */
  cardPaymentsEnabled: boolean;
  /** False until migration 0102 (card payments) has been run. */
  cardReady: boolean;
  /** The card fee added for a family who pays by card. */
  cardFee: CardFeeRate;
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
  cardReady: false,
  cardFee: DEFAULT_CARD_FEE,
  updatedAt: null,
};

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

export async function getBillingSettings(client?: Client): Promise<BillingSettings> {
  const supabase = client ?? createClient();
  const { data, error } = await (supabase.from("billing_settings") as any).select("*").eq("id", true).maybeSingle();
  if (error) return BILLING_DEFAULTS;
  if (!data) {
    // Nothing saved yet. Card payments are ready once the 0102 update has added their table.
    const probe = await (supabase.from("card_payments") as any).select("id").limit(1);
    return { ...BILLING_DEFAULTS, ready: true, cardReady: !probe.error };
  }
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
    cardReady: data.card_fee_percent !== undefined && data.card_fee_percent !== null,
    cardFee: {
      percent: data.card_fee_percent == null ? DEFAULT_CARD_FEE.percent : Number(data.card_fee_percent),
      fixed: data.card_fee_fixed == null ? DEFAULT_CARD_FEE.fixed : Number(data.card_fee_fixed),
    },
    updatedAt: data.updated_at ?? null,
  };
}

export type CardOffer = {
  /** Show the card option to this viewer. */
  offered: boolean;
  /** Stripe test keys: only an admin is offered it, and a payment never touches a balance. */
  test: boolean;
  rate: CardFeeRate;
};

/** Whether the card option is shown.
 *  • Not connected, or the 0102 update not run: never.
 *  • TEST keys: only to a signed-in admin opening a payment page (never in
 *    an email, never to a family), so the centre can try it end to end.
 *  • LIVE keys: to families, once the switch in Settings is on. */
export function cardOffer(settings: BillingSettings, viewer: { admin?: boolean } = {}, config: StripeConfig = stripeConfig()): CardOffer {
  const off = { offered: false, test: config.mode === "test", rate: settings.cardFee };
  if (!settings.cardReady || !config.ready) return off;
  if (config.mode === "test") return { ...off, offered: viewer.admin === true };
  return { offered: settings.cardPaymentsEnabled, test: false, rate: settings.cardFee };
}

/** Card button in invoice emails and on the PDF: only with live keys and the switch on. A test never reaches a family. */
export function cardPaymentsLive(settings: BillingSettings, config: StripeConfig = stripeConfig()): boolean {
  const offer = cardOffer(settings, {}, config);
  return offer.offered && !offer.test;
}
