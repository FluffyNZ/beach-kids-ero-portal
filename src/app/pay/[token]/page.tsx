import type { Metadata } from "next";
import { CopyDetails, type CopyRow } from "@/components/pay/copy-details";
import { getPayPage, hasInvoice } from "@/lib/data/pay-page";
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

export default async function PayPage({ params }: { params: { token: string } }) {
  const page = await getPayPage(params.token);

  if (!hasInvoice(page)) {
    if (page.state === "invalid") return <Message title="This link isn’t right" body="Please open the link from your latest invoice email again. If it still doesn’t work, get in touch and we’ll help." phone={page.phone} />;
    if (page.state === "expired") return <Message title="This link has expired" body="For your security, payment links stop working after a while. Your invoice email and PDF still show our bank details, or we can send you a new link." phone={page.phone} />;
    return <Message title="We can’t show this invoice right now" body="Please try again shortly, or use the bank details in your invoice email." phone={page.phone} />;
  }
  if (page.state === "void") return <Message title="This invoice was cancelled" body={`Invoice ${page.invoiceNumber} is no longer payable. Please don’t pay it. If we’ve sent you a replacement, use the link in that email.`} phone={page.phone} />;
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

      <h2 className="mt-6 text-[22px] text-[#153849]" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>
        Bank transfer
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
