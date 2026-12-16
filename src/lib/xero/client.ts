import "server-only";
import type { XeroBankAccountOption, XeroReceivedPayment } from "@/lib/types";

// Thin wrapper over Xero's OAuth2 + Accounting API using plain fetch — no
// SDK dependency, since Xero's API is just REST + standard OAuth2 and a
// dependency would need your separate approval (same rule as html-to-image
// and resend) for something a dozen fetch calls already cover.
//
// Read-only: every call here is a GET. Nothing in this file ever writes to
// Xero. Scopes requested are exactly what reading bank transactions and
// bank account names needs, nothing more.

const AUTHORIZE_URL = "https://login.xero.com/identity/connect/authorize";
const TOKEN_URL = "https://identity.xero.com/connect/token";
const CONNECTIONS_URL = "https://api.xero.com/connections";
const API_BASE = "https://api.xero.com/api.xro/2.0";

// Xero deprecated the old broad "accounting.transactions" (and its
// ".read" sibling) in favour of granular per-resource scopes — every app
// created after March 2026 (this one included) only gets the new ones,
// so the old broad scope name is rejected outright with invalid_scope.
// accounting.banktransactions.read is the correct read-only scope for
// reading bank transactions under the new model.
//
// accounting.payments.read (added for Fees → Match payments) lets Earlydesk
// READ payments applied to Xero invoices. Still read-only — nothing here
// writes back to Xero. Existing connections must be reconnected once so
// Xero asks for the extra permission.
export const XERO_SCOPES =
  "offline_access accounting.banktransactions.read accounting.payments.read accounting.settings.read";

function requireXeroEnv(): { clientId: string; clientSecret: string } {
  const clientId = process.env.XERO_CLIENT_ID;
  const clientSecret = process.env.XERO_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error(
      "XERO_CLIENT_ID / XERO_CLIENT_SECRET aren't set yet. Create a Xero Developer App at developer.xero.com, then add both as environment variables (Vercel → Settings → Environment Variables) and redeploy."
    );
  }
  return { clientId, clientSecret };
}

function basicAuthHeader(clientId: string, clientSecret: string): string {
  return "Basic " + Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
}

export function getXeroAuthorizeUrl(redirectUri: string, state: string): string {
  const { clientId } = requireXeroEnv();
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: XERO_SCOPES,
    state,
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

export type XeroTokenResult = {
  accessToken: string;
  refreshToken: string;
  expiresAt: string; // ISO timestamp
};

async function parseTokenResponse(res: Response): Promise<XeroTokenResult> {
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.access_token) {
    const detail = body?.error_description || body?.error || res.statusText;
    throw new Error(`Xero didn't return a valid token (${res.status}): ${detail}`);
  }
  const expiresInSeconds = typeof body.expires_in === "number" ? body.expires_in : 1800;
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
  };
}

export async function exchangeXeroCode(code: string, redirectUri: string): Promise<XeroTokenResult> {
  const { clientId, clientSecret } = requireXeroEnv();
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: basicAuthHeader(clientId, clientSecret),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri }).toString(),
  });
  return parseTokenResponse(res);
}

// Xero rotates refresh tokens on every use — the caller MUST persist the
// new refreshToken this returns, the old one stops working immediately.
export async function refreshXeroTokens(refreshToken: string): Promise<XeroTokenResult> {
  const { clientId, clientSecret } = requireXeroEnv();
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: basicAuthHeader(clientId, clientSecret),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }).toString(),
  });
  return parseTokenResponse(res);
}

export type XeroOrganisation = { tenantId: string; tenantName: string };

/** Every Xero organisation this app is connected to. A Xero login can
 * connect several (e.g. Beach Kids Limited and Beach Kids Waihi), so the
 * one Earlydesk reads from is chosen explicitly — never just the first. */
export async function getXeroTenants(accessToken: string): Promise<XeroOrganisation[]> {
  const res = await fetch(CONNECTIONS_URL, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Could not read your Xero organisations (${res.status}).`);
  const connections = await res.json();
  return (Array.isArray(connections) ? connections : [])
    .filter((c: any) => c?.tenantId && (c.tenantType ?? "ORGANISATION") === "ORGANISATION")
    .map((c: any) => ({ tenantId: c.tenantId, tenantName: c.tenantName ?? "Xero organisation" }))
    .sort((a: XeroOrganisation, b: XeroOrganisation) => a.tenantName.localeCompare(b.tenantName));
}

async function xeroApiGet(path: string, accessToken: string, tenantId: string): Promise<any> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "xero-tenant-id": tenantId,
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    const err = new Error(`Xero API request failed (${res.status}): ${body.slice(0, 300)}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export async function getXeroBankAccounts(accessToken: string, tenantId: string): Promise<XeroBankAccountOption[]> {
  const where = encodeURIComponent('Type=="BANK"');
  const data = await xeroApiGet(`/Accounts?where=${where}`, accessToken, tenantId);
  return (data.Accounts ?? []).map((a: any) => ({
    accountId: a.AccountID,
    name: a.Name,
    code: a.Code ?? null,
  }));
}

// Xero's classic API serialises dates as "/Date(1699920000000+0000)/"
// even when Accept: application/json is set — this pulls out the
// millisecond timestamp and returns a plain "YYYY-MM-DD" string.
function parseXeroDate(value: string | null | undefined): string {
  if (!value) return new Date().toISOString().slice(0, 10);
  const match = /\/Date\((\d+)/.exec(value);
  if (!match) return value.slice(0, 10);
  return new Date(Number(match[1])).toISOString().slice(0, 10);
}

/** The most recent "money received" transactions in one bank account —
 * newest first, bounded to one page (100 — confirmed against a real
 * account: BankTransactions does NOT cap itself at 100 when `page` is
 * left off, it returns the account's entire history, which for a bank
 * feed that's been running for years can be several thousand rows and
 * makes both this query and the page listing them painfully slow).
 * Explicitly requesting page=1 with order=Date DESC gets the 100 most
 * recent instead, which comfortably covers any realistic weekly/
 * fortnightly sync. Only Type=="RECEIVE" (money in) — SPEND transactions
 * (money out, e.g. your own bills) are never considered. */
export async function getXeroReceivedPayments(
  accessToken: string,
  tenantId: string,
  bankAccountId: string
): Promise<XeroReceivedPayment[]> {
  const where = encodeURIComponent(`Type=="RECEIVE" && BankAccount.AccountID=Guid("${bankAccountId}")`);
  const data = await xeroApiGet(`/BankTransactions?where=${where}&order=Date DESC&page=1`, accessToken, tenantId);
  return (data.BankTransactions ?? []).map((t: any) => ({
    bankTransactionId: t.BankTransactionID,
    date: parseXeroDate(t.Date),
    amount: typeof t.Total === "number" ? t.Total : Number(t.Total ?? 0),
    reference: t.Reference || null,
    contactName: t.Contact?.Name || null,
  }));
}

// ---------------------------------------------------------------------------
// Fees → Match payments (read-only)

export type XeroFeeTransaction = {
  source: "bank_transaction" | "invoice_payment";
  xeroId: string;
  xeroType: string | null;
  bankAccountId: string | null;
  date: string;
  amount: number;
  payerName: string | null;
  reference: string | null;
  details: string | null;
  xeroInvoiceNumber: string | null;
  status: string | null;
  isReconciled: boolean | null;
  updatedAt: string | null;
  /** Xero's own line items (bank transactions only). Read-only copy. */
  lines?: XeroLine[];
  lineAmountTypes?: string | null;
  subTotal?: number | null;
  totalTax?: number | null;
};

export type XeroLine = {
  account_code: string | null;
  account_name: string | null;
  description: string | null;
  line_amount: number;
  tax_type: string | null;
  tax_amount: number;
};

function num(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** Code → name for every account in the chart of accounts (settings.read). */
export async function getXeroAccountNames(accessToken: string, tenantId: string): Promise<Map<string, string>> {
  const data = await xeroApiGet(`/Accounts`, accessToken, tenantId);
  const out = new Map<string, string>();
  for (const a of data.Accounts ?? []) if (a?.Code && a?.Name) out.set(String(a.Code), String(a.Name));
  return out;
}

function parseXeroTimestamp(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /\/Date\((\d+)/.exec(value);
  if (match) return new Date(Number(match[1])).toISOString();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function xeroDateTime(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return `DateTime(${y},${String(m).padStart(2, "0")},${String(d).padStart(2, "0")})`;
}

/** Most pages read in one sync, per source (100 records a page). Keeps a
 * sync well inside Xero's 60-calls-a-minute limit. */
export const XERO_SYNC_PAGE_LIMIT = 20;

/** Every bank transaction (money in, money out and transfers — the caller
 * classifies them) in one bank account dated on or after `fromDate`.
 * Paged, oldest first. Returns `truncated` if the page limit was hit. */
export async function getXeroBankTransactionsSince(
  accessToken: string,
  tenantId: string,
  bankAccountId: string,
  fromDate: string
): Promise<{ rows: XeroFeeTransaction[]; truncated: boolean }> {
  const where = encodeURIComponent(`BankAccount.AccountID==Guid("${bankAccountId}")&&Date>=${xeroDateTime(fromDate)}`);
  const rows: XeroFeeTransaction[] = [];
  for (let page = 1; page <= XERO_SYNC_PAGE_LIMIT; page++) {
    const data = await xeroApiGet(`/BankTransactions?where=${where}&order=Date ASC&page=${page}`, accessToken, tenantId);
    const list: any[] = data.BankTransactions ?? [];
    for (const t of list) {
      const lineText = (t.LineItems ?? [])
        .map((li: any) => li?.Description)
        .filter(Boolean)
        .join("; ");
      rows.push({
        source: "bank_transaction",
        xeroId: t.BankTransactionID,
        xeroType: t.Type ?? null,
        bankAccountId: t.BankAccount?.AccountID ?? bankAccountId,
        date: parseXeroDate(t.Date),
        amount: typeof t.Total === "number" ? t.Total : Number(t.Total ?? 0),
        payerName: t.Contact?.Name || null,
        reference: t.Reference || null,
        details: lineText ? lineText.slice(0, 500) : null,
        xeroInvoiceNumber: null,
        status: t.Status ?? null,
        isReconciled: typeof t.IsReconciled === "boolean" ? t.IsReconciled : null,
        updatedAt: parseXeroTimestamp(t.UpdatedDateUTC),
        lines: (t.LineItems ?? []).map((li: any) => ({
          account_code: li?.AccountCode ? String(li.AccountCode) : null,
          account_name: null,
          description: li?.Description ? String(li.Description).slice(0, 500) : null,
          line_amount: num(li?.LineAmount),
          tax_type: li?.TaxType ? String(li.TaxType) : null,
          tax_amount: num(li?.TaxAmount),
        })),
        lineAmountTypes: t.LineAmountTypes ?? null,
        subTotal: t.SubTotal === undefined || t.SubTotal === null ? null : num(t.SubTotal),
        totalTax: t.TotalTax === undefined || t.TotalTax === null ? null : num(t.TotalTax),
      });
    }
    if (list.length < 100) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}

/** Payments applied to Xero sales invoices (ACCRECPAYMENT) on or after
 * `fromDate`, limited to the chosen bank account. Needs the
 * accounting.payments.read scope — a 401/403 here means Xero needs to be
 * reconnected to grant it. */
export async function getXeroInvoicePaymentsSince(
  accessToken: string,
  tenantId: string,
  bankAccountId: string,
  fromDate: string
): Promise<{ rows: XeroFeeTransaction[]; truncated: boolean }> {
  const where = encodeURIComponent(`PaymentType=="ACCRECPAYMENT"&&Date>=${xeroDateTime(fromDate)}`);
  const rows: XeroFeeTransaction[] = [];
  for (let page = 1; page <= XERO_SYNC_PAGE_LIMIT; page++) {
    const data = await xeroApiGet(`/Payments?where=${where}&order=Date ASC&page=${page}`, accessToken, tenantId);
    const list: any[] = data.Payments ?? [];
    for (const p of list) {
      const accountId = p.Account?.AccountID ?? null;
      if (accountId && accountId !== bankAccountId) continue;
      rows.push({
        source: "invoice_payment",
        xeroId: p.PaymentID,
        xeroType: p.PaymentType ?? "ACCRECPAYMENT",
        bankAccountId: accountId,
        date: parseXeroDate(p.Date),
        amount: typeof p.Amount === "number" ? p.Amount : Number(p.Amount ?? 0),
        payerName: p.Invoice?.Contact?.Name || null,
        reference: p.Reference || null,
        details: null,
        xeroInvoiceNumber: p.Invoice?.InvoiceNumber || null,
        status: p.Status ?? null,
        isReconciled: typeof p.IsReconciled === "boolean" ? p.IsReconciled : null,
        updatedAt: parseXeroTimestamp(p.UpdatedDateUTC),
      });
    }
    if (list.length < 100) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}
