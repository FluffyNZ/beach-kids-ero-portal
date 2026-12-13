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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (iso: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : null;
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-[#eef4f3] px-0 py-0 text-[#274553] sm:px-4 sm:py-8" data-pay-page>
      <div className="mx-auto w-full max-w-[560px] overflow-hidden bg-white sm:rounded-[18px] sm:shadow-sm">
        <div className="flex h-[5px]" aria-hidden="true">
          {["#E57357", "#F4B746", "#6BA889", "#258D93"].map((c) => (
            <span key={c} className="h-full flex-1" style={{ background: c }} />
          ))}
        </div>
        <div className="px-5 pb-7 sm:px-8">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/email/beach-kids.png" alt="Beach Kids Waihi" width={112} height={112} className="-ml-2 h-28 w-28" />
          {children}
        </div>
      </div>
      <p className="mx-auto flex max-w-[560px] items-center justify-center gap-2 px-5 py-4 text-xs text-[#506971]">
        Secure page by
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/email/earlydesk.png" alt="Earlydesk" width={72} height={15} className="h-[15px] w-[72px]" />
      </p>
    </main>
  );
}

function Message({ title, body, phone }: { title: string; body: string; phone: string }) {
  return (
    <Shell>
      <h1 className="font-serif text-[28px] leading-tight text-[#153849]" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>
        {title}
      </h1>
      <p className="mt-2 text-base leading-6">{body}</p>
      <p className="mt-4 text-base leading-6">
        Questions? Text or call us on{" "}
        <a href={`tel:+64${phone.replace(/\D/g, "").replace(/^0/, "")}`} className="font-semibold text-[#006964] underline underline-offset-4">
          {phone}
        </a>
        .
      </p>
    </Shell>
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
  if (page.state === "paid") return <Message title="You’re all sorted" body={`Invoice ${page.invoiceNumber} for ${page.period} is paid in full. There’s nothing more to pay. Thank you!`} phone={page.phone} />;

  const rows: CopyRow[] = [
    { key: "name", label: "Account name", shown: page.payee, copied: page.payee },
    { key: "account", label: "Account number", shown: page.account, copied: page.accountDigits, mono: true },
    { key: "reference", label: "Your reference", shown: page.reference, copied: page.reference, mono: true },
    { key: "amount", label: "Amount", shown: money(page.amount), copied: page.amount.toFixed(2), mono: true },
  ];
  const due = shortDate(page.dueDate);

  return (
    <Shell>
      <h1 className="text-[28px] leading-tight text-[#153849]" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>
        Pay your invoice
      </h1>
      <p className="mt-1 text-sm text-[#486170]">
        {page.invoiceNumber} · {page.period}
      </p>

      <div className="relative mt-4 overflow-hidden rounded-xl bg-[#fff5df]" data-pay-amount>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/email/waihi.png" alt="" className="pointer-events-none absolute bottom-0 right-0 h-full w-auto max-w-[52%] object-contain object-right-bottom" />
        <div className="relative px-5 py-4">
          <p className="text-[11px] font-bold uppercase tracking-[1.5px] text-[#795337]">Left to pay</p>
          <p className="text-[40px] font-bold leading-[48px] tracking-tight text-[#153849]">{money(page.amount)}</p>
          <p className="text-[15px] text-[#153849]">{due ? `Due ${due}` : "Due within 7 days"}</p>
        </div>
      </div>

      {returned === "cancelled" && (
        <p role="status" className="mt-4 rounded-xl bg-[#eef4f3] px-4 py-3 text-[15px] leading-6 text-[#153849]" data-card-cancelled>
          No payment was taken. You can try again, or pay by bank transfer below.
        </p>
      )}
      {returned === "error" && (
        <p role="alert" className="mt-4 rounded-xl border border-[#E57357]/50 bg-[#fdf1ee] px-4 py-3 text-[15px] leading-6 text-[#153849]" data-card-error>
          We couldn’t open the card payment page just now. Nothing was charged. Please try again in a minute, or pay by bank transfer below.
        </p>
      )}
      {page.cardNotice === "test_paid" && (
        <p role="status" className="mt-4 rounded-xl bg-[#fff5df] px-4 py-3 text-[15px] leading-6 text-[#153849]" data-card-test-paid>
          <strong>Test payment received.</strong> Stripe confirmed it to Earlydesk. No money moved, and this invoice and the family’s balance are unchanged.
        </p>
      )}

      {page.card && (
        <section className="mt-6" data-card-section>
          <h2 className="text-[22px] text-[#153849]" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>
            Pay by card
          </h2>
          {page.card.test && (
            <p className="mt-2 rounded-xl bg-[#fff5df] px-4 py-3 text-[15px] leading-6 text-[#153849]" data-card-test-banner>
              <strong>Test mode.</strong> Only you can see this, because you’re signed in as an admin. Families don’t see a card option yet. Use Stripe’s test card 4242 4242 4242 4242; no money moves and nothing is recorded against this invoice.
            </p>
          )}
          <dl className="mt-3 text-[15px] leading-6 text-[#274553]">
            <div className="flex justify-between border-t border-[#dce7e6] py-2">
              <dt>Invoice balance</dt>
              <dd className="tabular-nums">{money(page.amount)}</dd>
            </div>
            <div className="flex justify-between border-t border-[#dce7e6] py-2">
              <dt>Card payment fee ({page.card.rate})</dt>
              <dd className="tabular-nums" data-card-fee>{money(page.card.fee)}</dd>
            </div>
            <div className="flex justify-between border-y border-[#dce7e6] py-2 font-bold text-[#153849]">
              <dt>Total charged to your card</dt>
              <dd className="tabular-nums" data-card-total>{money(page.card.total)}</dd>
            </div>
          </dl>
          <form method="post" action={`/pay/${params.token}/card`} className="mt-3">
            <button type="submit" className="block min-h-[52px] w-full rounded-[9px] bg-[#006964] px-4 text-[17px] font-bold text-white hover:bg-[#00524e] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#006964] focus-visible:ring-offset-2" data-pay-card>
              Pay {money(page.card.total)} by card
            </button>
          </form>
          <p className="mt-2 text-sm leading-5 text-[#486170]">
            You’ll pay on Stripe’s secure page with Visa, Mastercard, Apple Pay or Google Pay. The fee is charged by the card payment provider. Bank transfer has no fee.
          </p>
        </section>
      )}

      <h2 className="mt-6 text-[22px] text-[#153849]" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>
        Bank transfer{page.card ? " (no fee)" : ""}
      </h2>
      <p className="mb-2 mt-1 text-[15px] leading-6 text-[#486170]">Copy each detail into your banking app. Please use your reference so we can match your payment.</p>
      <CopyDetails rows={rows} />

      <p className="mt-3 text-[15px] leading-6 text-[#486170]">
        If you’ve already paid, or your automatic payment covers this, there’s no need to pay again. Bank payments can take a day or two to show here.
      </p>
      <p className="mt-4 border-t border-[#dce7e6] pt-4 text-[15px] leading-6">
        Need a hand or a bit more time? Text or call us on{" "}
        <a href={`tel:+64${page.phone.replace(/\D/g, "").replace(/^0/, "")}`} className="whitespace-nowrap font-semibold text-[#006964] underline underline-offset-4">
          {page.phone}
        </a>
        . We’re happy to help.
      </p>
    </Shell>
  );
}
