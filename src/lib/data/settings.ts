import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getFeeSettings } from "@/lib/data/fees";
import { getMarketingConnections, getMarketingSettings } from "@/lib/data/marketing";
import { getXeroConnectionStatus } from "@/lib/data/xero";
import { getContactFromAddress, getInvoiceFromAddress } from "@/lib/email/resend-client";
import { ADMIN_PHONE, BANK_ACCOUNT_NAME, BANK_ACCOUNT_NUMBER } from "@/lib/email/invoice-email";
import type { FeeSettings } from "@/lib/types";

export type ConnectionTone = "ready" | "attention" | "action" | "neutral";

export type ConnectionRow = {
  key: string;
  name: string;
  status: string;
  tone: ConnectionTone;
  detail: string;
  href: string;
  linkLabel: string;
};

export type AccountRow = { id: string; name: string; email: string; role: "admin" | "manager"; isYou: boolean };

export type SettingsData = {
  me: { id: string; name: string; email: string; role: "admin" | "manager" };
  accounts: AccountRow[];
  fees: FeeSettings;
  closure: { lastDayOpen: string | null; reopening: string | null };
  centre: { familyEmailsFrom: SenderInfo; invoicesFrom: SenderInfo; paymentAccountName: string; paymentAccountNumber: string; phone: string };
  connections: ConnectionRow[];
};

export type SenderInfo = { address: string; testOnly: boolean };

function sender(value: string): SenderInfo {
  return { address: value, testOnly: /@resend\.dev>?$/i.test(value.trim()) };
}

function roleOf(value: unknown): "admin" | "manager" {
  return value === "admin" ? "admin" : "manager";
}

export async function getSettingsData(): Promise<SettingsData | null> {
  const profile = await getCurrentProfile();
  if (!profile) return null;
  const supabase = createClient();

  const [{ data: profiles }, fees, marketing, connections, xero] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email, role").order("full_name", { ascending: true }),
    getFeeSettings(),
    getMarketingSettings(),
    getMarketingConnections().catch(() => []),
    getXeroConnectionStatus().catch(() => null),
  ]);

  const accounts: AccountRow[] = ((profiles ?? []) as any[]).map((p) => ({
    id: p.id,
    name: p.full_name,
    email: p.email,
    role: roleOf(p.role),
    isYou: p.id === profile.id,
  }));

  const meta = (platform: "facebook_page" | "instagram_business", name: string): ConnectionRow => {
    const c = connections.find((x) => x.platform === platform);
    const status = c?.status ?? "disconnected";
    return {
      key: platform,
      name,
      status: status === "connected" ? "Connected" : status === "expired" ? "Needs reconnecting" : status === "error" ? "Connection problem" : "Not connected",
      tone: status === "connected" ? "ready" : status === "disconnected" ? "neutral" : "action",
      detail:
        status === "connected"
          ? c?.externalAccountName ?? "Connected"
          : status === "disconnected"
            ? platform === "instagram_business"
              ? "Connects together with the Facebook Page."
              : "Posts can still be drafted."
            : "Reconnect to keep publishing.",
      href: "/marketing/settings#accounts",
      linkLabel: status === "connected" ? "Manage in Marketing" : status === "disconnected" ? "Connect in Marketing" : "Reconnect in Marketing",
    };
  };

  const xeroRow: ConnectionRow = {
    key: "xero",
    name: "Xero bank feed",
    status: !xero ? "Couldn't check" : xero.connected ? (xero.bankAccountId ? "Connected" : "Choose a bank account") : "Not connected",
    tone: !xero ? "attention" : xero.connected ? (xero.bankAccountId ? "ready" : "attention") : "neutral",
    detail: !xero
      ? "Open Finance connections to check."
      : xero.connected
        ? [xero.tenantName, xero.bankAccountName].filter(Boolean).join(" · ") || "Connected"
        : "Payments can still be recorded by hand.",
    href: "/finances/xero",
    linkLabel: xero?.connected ? "Manage in Finance" : "Connect in Finance",
  };

  const emailConfigured = Boolean(process.env.RESEND_API_KEY);
  const emailRow: ConnectionRow = {
    key: "email",
    name: "Email sending",
    status: emailConfigured ? "Set up" : "Not set up",
    tone: emailConfigured ? "ready" : "neutral",
    detail: emailConfigured ? "Invoices, statements and family emails can be sent." : "Emails can't be sent until this is set up.",
    href: "/finances/xero",
    linkLabel: "View in Finance",
  };

  return {
    me: { id: profile.id, name: profile.full_name, email: profile.email, role: roleOf(profile.role) },
    accounts,
    fees,
    closure: { lastDayOpen: marketing.christmasClosureStart, reopening: marketing.christmasReopeningDate },
    centre: {
      familyEmailsFrom: sender(getContactFromAddress()),
      invoicesFrom: sender(getInvoiceFromAddress()),
      paymentAccountName: BANK_ACCOUNT_NAME,
      paymentAccountNumber: BANK_ACCOUNT_NUMBER,
      phone: ADMIN_PHONE,
    },
    connections: [xeroRow, meta("facebook_page", "Facebook Page"), meta("instagram_business", "Instagram"), emailRow],
  };
}
