import type { Metadata } from "next";
import { CopyDetails, type CopyRow } from "@/components/pay/copy-details";
import { getPayPage, hasInvoice } from "@/lib/data/pay-page";
import { getCurrentProfile } from "@/lib/data/profiles";
import { money } from "@/lib/email/weekly-invoice-email";

// A family's payment page, opened from the link in their invoice email.
// Nobody is signed in. It shows the least needed to pay one invoice, never
// lists children, and opening it can't charge or change anything.
export const metadata: Metadata = { title: "Pay your invoice", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const longDate = (iso: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : null;
};

// The Earlydesk look (shared with the invoice emails and PDF): DM Sans,
// charcoal and lilac, rounded corners and subtle dividers.
const C = { charcoal: "#292735", lilacInk: "#62527E", lilacSoft: "#EEE9F5", canvas: "#FAF9F6", muted: "#625F6D", line: "#E8E5EB", greenSoft: "#E9F3EC", greenInk: "#365A45" };
const FONTS = `@font-face{font-family:'DM Sans';font-style:normal;font-weight:400;font-display:swap;src:url(/email/dm-sans-400.woff) format('woff')}@font-face{font-family:'DM Sans';font-style:normal;font-weight:700;font-display:swap;src:url(/email/dm-sans-700.woff) format('woff')}`;
const FONT_STACK = "'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif";
const tel = (phone: string) => `tel:+64${phone.replace(/\D/g, "").replace(/^0/, "")}`;

function Shell({ children, title, meta }: { children: React.ReactNode; title: string; meta?: string }) {
  return (
    <main className="min-h-screen px-0 py-0 sm:px-4 sm:py-8" style={{ background: C.canvas, color: C.charcoal, fontFamily: FONT_STACK }} data-pay-page>
      <style dangerouslySetInnerHTML={{ __html: FONTS }} />
      <div className="mx-auto w-full max-w-[600px] bg-white sm:rounded-[22px] sm:border" style={{ borderColor: C.line }}>
        <div className="px-5 pb-7 sm:px-9">
          <header className="flex items-center justify-between gap-3 border-b" style={{ borderColor: C.line }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/email/beach-kids.png" alt="Beach Kids Waihi" width={104} height={104} className="-ml-1 h-[88px] w-[88px] shrink-0 sm:h-[104px] sm:w-[104px]" />
            <div className="min-w-0 text-right">
              <h1 className="text-[22px] font-bold leading-tight tracking-[-0.03em] sm:text-[26px]">{title}</h1>
              {meta && <p className="mt-1 text-[13px] leading-5 sm:text-sm" style={{ color: C.muted }}>{meta}</p>}
            </div>
          </header>
          {children}
        </div>
      </div>
      <p className="mx-auto flex max-w-[600px] items-center justify-center gap-2 px-5 py-5 text-[13px]" style={{ color: C.muted }}>
        Secure page by
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/email/earlydesk.png" alt="Earlydesk" width={89} height={18} className="h-[18px] w-[89px]" />
      </p>
    </main>
  );
}

function Help({ phone, lead = "Need a hand?" }: { phone: string; lead?: string }) {
  return (
    <p className="mt-5 border-t pt-5 text-[15.5px] leading-6" style={{ borderColor: C.line }}>
      {lead} Just text or call us on{" "}
      <a href={tel(phone)} className="whitespace-nowrap font-bold no-underline" style={{ color: C.lilacInk }}>
        {phone}
      </a>
      .
    </p>
  );
}

function Message({ title, body, phone }: { title: string; body: string; phone: string }) {
  return (
    <Shell title="Your invoice">
      <h2 className="mt-6 text-[24px] font-bold leading-[30px] tracking-[-0.03em]">{title}</h2>
      <p className="mt-2 text-base leading-6">{body}</p>
      <Help phone={phone} lead="Questions?" />
    </Shell>
  );
}

function Notice({ tone, children, ...rest }: { tone: "lilac" | "canvas" | "alert"; children: React.ReactNode } & Record<string, unknown>) {
  const style = tone === "alert" ? { background: "#FBF0F0", border: "1px solid #E7C3C3" } : { background: tone === "lilac" ? C.lilacSoft : C.canvas };
  return (
    <p className="mt-4 rounded-2xl px-4 py-3 text-[15px] leading-6" style={style} {...rest}>
      {children}
    </p>
  );
}

function NoFee() {
  return (
    <span className="ml-2 inline-block rounded-full px-2.5 py-0.5 align-middle text-xs font-bold leading-5" style={{ background: C.greenSoft, color: C.greenInk }} data-no-fee>
      No fee
    </span>
  );
}

async function viewerIsAdmin(): Promise<boolean> {
  try {
    const profile = (await getCurrentProfile()) as { role?: string | null; active?: boolean | null } | null;
    return Boolean(profile && profile.role === "admin" && profile.active !== false);
  } catch {
    return false;
  }
}

export default async function PayPage({ params, searchParams }: { params: { token: string }; searchParams?: { card?: string; pay?: string } }) {
  const returned = typeof searchParams?.card === "string" ? searchParams.card : null;
  const page = await getPayPage(params.token, { viewerAdmin: await viewerIsAdmin(), returned });

  if (!hasInvoice(page)) {
    if (page.state === "invalid") return <Message title="This link isn’t right" body="Please open the link from your latest invoice email again. If it still doesn’t work, get in touch and we’ll help." phone={page.phone} />;
    if (page.state === "expired") return <Message title="This link has expired" body="For your security, payment links stop working after a while. Your invoice email and PDF still show our bank details, or we can send you a new link." phone={page.phone} />;
    return <Message title="We can’t show this invoice right now" body="Please try again shortly, or use the bank details in your invoice email." phone={page.phone} />;
  }
  if (page.state === "void") return <Message title="This invoice was cancelled" body={`Invoice ${page.invoiceNumber} is no longer payable. Please don’t pay it. If we’ve sent you a replacement, use the link in that email.`} phone={page.phone} />;
  if (page.state === "open" && page.cardNotice === "confirming") {
    return <Message title="Thanks, we’re confirming your payment" body={`Your card payment for invoice ${page.invoiceNumber} is being confirmed. This usually takes less than a minute, and we’ll email you a confirmation. There’s no need to pay again.`} phone={page.phone} />;
  }
  if (page.state === "paid" && !page.full) return <Message title="You’re all sorted" body={`Invoice ${page.invoiceNumber} for ${page.period} is paid in full. There’s nothing more to pay. Thank you!`} phone={page.phone} />;

  // When the family owes more than this invoice, the page leads with their
  // whole account balance, and they can pay all of it or just this invoice.
  const full = page.full;
  const thisOpen = page.state === "open";
  const payAmount = full ? full.amount : page.amount;
  const rows: CopyRow[] = [
    { key: "name", label: "Account name", shown: page.payee, copied: page.payee },
    { key: "account", label: "Account number", shown: page.account, copied: page.accountDigits, note: "without hyphens" },
    { key: "reference", label: "Reference", shown: page.reference, copied: page.reference },
    { key: "amount", label: "Amount (NZD)", shown: money(payAmount), copied: payAmount.toFixed(2) },
  ];
  const due = longDate(page.dueDate);
  const cardButton = "block min-h-[52px] w-full rounded-full px-4 text-[17px] font-bold tracking-[-0.01em] transition-colors hover:opacity-90 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-[#A393CB] focus-visible:ring-offset-2";

  return (
    <Shell title={full ? "Pay your account" : "Pay your invoice"} meta={`${page.invoiceNumber}  ·  ${page.period}`}>
      <div className="relative mt-6 overflow-hidden rounded-2xl" style={{ background: C.lilacSoft }} data-pay-amount>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/email/coast-lilac.png" alt="" className="pointer-events-none absolute bottom-0 right-0 h-auto w-[42%] sm:h-full sm:w-auto sm:max-w-[54%] sm:object-cover sm:object-right-bottom" />
        <div className="relative px-5 py-5 sm:px-6">
          <p className="text-[15px] font-bold leading-5 tracking-[-0.01em] sm:text-base" style={{ color: C.lilacInk }}>
            {full ? "Total amount owing" : "Left to pay"}
          </p>
          <p className="mt-1 text-[40px] font-bold leading-[48px] tracking-[-0.04em] sm:text-[46px] sm:leading-[54px]">
            {money(payAmount)}{" "}
            <span className="text-[12px] font-bold tracking-normal" style={{ color: C.lilacInk }}>
              NZD
            </span>
          </p>
          {full ? (
            <p className="mt-1 max-w-[62%] text-[15px] leading-5 sm:max-w-none sm:text-base" data-full-note>
              {thisOpen ? (
                <>
                  This invoice {money(page.amount)}
                  <span className="hidden sm:inline"> · </span>
                  <br className="sm:hidden" />
                  {due ? `due ${due}` : "due within 7 days"}
                  <br />
                  Previous outstanding fees {money(full.otherInvoices)}
                </>
              ) : (
                "This invoice is paid. This is what’s owing on your other invoices."
              )}
            </p>
          ) : (
            <p className="mt-1 text-[15px] leading-5 sm:text-base">{due ? `Due ${due}` : "Due within 7 days"}</p>
          )}
        </div>
      </div>

      {returned === "cancelled" && (
        <Notice tone="canvas" role="status" data-card-cancelled>
          No payment was taken. You can try again, or pay by bank transfer below.
        </Notice>
      )}
      {returned === "error" && (
        <Notice tone="alert" role="alert" data-card-error>
          We couldn’t open the card payment page just now. Nothing was charged. Please try again in a minute, or pay by bank transfer below.
        </Notice>
      )}
      {page.cardNotice === "test_paid" && (
        <Notice tone="lilac" role="status" data-card-test-paid>
          <strong>Test payment received.</strong> Stripe confirmed it to Earlydesk. No money moved, and this invoice and the family’s balance are unchanged.
        </Notice>
      )}

      {(page.card || full?.card) && (
        <section className="mt-7" data-card-section>
          <h2 className="text-[20px] font-bold leading-[30px] tracking-[-0.03em]">Pay by credit or debit card</h2>
          {(page.card?.test ?? full?.card?.test ?? false) && (
            <Notice tone="lilac" data-card-test-banner>
              <strong>Test mode.</strong> Only you can see this, because you’re signed in as an admin. Families don’t see a card option yet. Use Stripe’s test card 4242 4242 4242 4242; no money moves and nothing is recorded against this invoice.
            </Notice>
          )}
          {full?.card ? (
            <>
              <dl className="mt-3 text-[15px] leading-6" data-card-full>
                <div className="flex justify-between gap-3 border-b py-3" style={{ borderColor: C.line }}>
                  <dt style={{ color: C.muted }}>Total amount owing</dt>
                  <dd className="font-bold tabular-nums">{money(full.amount)}</dd>
                </div>
                <div className="flex justify-between gap-3 border-b py-3" style={{ borderColor: C.line }}>
                  <dt style={{ color: C.muted }}>Card fee{page.card ? ` (${page.card.rate})` : ""}</dt>
                  <dd className="font-bold tabular-nums" data-card-fee>{money(full.card.fee)}</dd>
                </div>
                <div className="flex justify-between gap-3 py-3 text-[18px] font-bold">
                  <dt>Total to pay</dt>
                  <dd className="tabular-nums" data-card-total>{money(full.card.total)}</dd>
                </div>
              </dl>
              <form method="post" action={`/pay/${params.token}/card`} className="mt-2">
                <input type="hidden" name="scope" value="account" />
                <button type="submit" className={`${cardButton} text-white`} style={{ background: C.charcoal }} data-pay-card data-pay-scope="account">
                  Pay full balance {money(full.card.total)} →
                </button>
              </form>
              {thisOpen && page.card && (
                <form method="post" action={`/pay/${params.token}/card`} className="mt-3">
                  <input type="hidden" name="scope" value="invoice" />
                  <button type="submit" className={`${cardButton} border-2 bg-white`} style={{ borderColor: C.charcoal, color: C.charcoal }} data-pay-card-invoice data-pay-scope="invoice">
                    Pay this invoice only {money(page.card.total)} →
                  </button>
                  <p className="mt-2 text-center text-[14px] leading-5" style={{ color: C.muted }} data-card-invoice-breakdown>
                    {money(page.amount)} + {money(page.card.fee)} card fee
                  </p>
                </form>
              )}
            </>
          ) : page.card ? (
            <>
              <dl className="mt-3 text-[15px] leading-6">
                <div className="flex justify-between gap-3 border-b py-3" style={{ borderColor: C.line }}>
                  <dt style={{ color: C.muted }}>Invoice balance</dt>
                  <dd className="font-bold tabular-nums">{money(page.amount)}</dd>
                </div>
                <div className="flex justify-between gap-3 border-b py-3" style={{ borderColor: C.line }}>
                  <dt style={{ color: C.muted }}>Card fee ({page.card.rate})</dt>
                  <dd className="font-bold tabular-nums" data-card-fee>{money(page.card.fee)}</dd>
                </div>
                <div className="flex justify-between gap-3 py-3 text-[18px] font-bold">
                  <dt>Total to pay</dt>
                  <dd className="tabular-nums" data-card-total>{money(page.card.total)}</dd>
                </div>
              </dl>
              <form method="post" action={`/pay/${params.token}/card`} className="mt-2">
                <button type="submit" className={`${cardButton} text-white`} style={{ background: C.charcoal }} data-pay-card>
                  Pay {money(page.card.total)} by card →
                </button>
              </form>
            </>
          ) : null}
          <p className="mt-3 text-center text-[14.5px] leading-[22px]" style={{ color: C.muted }}>
            You’ll pay on Stripe’s secure page with Visa, Mastercard, Apple Pay or Google Pay. The card fee is charged by the card payment provider.
          </p>
        </section>
      )}

      <section className="mt-7" data-bank-section>
        <h2 className="text-[20px] font-bold leading-[30px] tracking-[-0.03em]">
          Bank transfer
          <NoFee />
        </h2>
        <p className="mb-1 mt-1 text-[15px] leading-6" style={{ color: C.muted }}>
          Copy each detail into your banking app. Please use the reference shown so we can match your payment.
        </p>
        <CopyDetails rows={rows} />
        {full && thisOpen && (
          <p className="mt-2 text-[14px] leading-5" style={{ color: C.muted }} data-bank-invoice-only>
            That’s your whole balance. This invoice on its own is {money(page.amount)}.
          </p>
        )}
      </section>

      <p className="mt-2 text-[15px] leading-6" style={{ color: C.muted }}>
        If you’ve paid in full or your automatic payment covers this invoice, you’re all sorted. Bank payments can take a day or two to show here.
      </p>
      <Help phone={page.phone} />
    </Shell>
  );
}
