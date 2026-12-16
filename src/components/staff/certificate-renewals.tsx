import Link from "next/link";
import { Panel } from "@/components/ui/panel";
import { fmtDate } from "@/lib/finance-format";
import { CERTIFICATE_CHOOSER } from "@/lib/certificates/constants";
import { getCertificateRenewals, type CertificateItem } from "@/lib/data/certificate-renewals";

const actionClass = "rounded text-sm font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700";

function expiryLabel(days: number) {
  if (days < 0) return days === -1 ? "Expired yesterday" : `Expired ${-days} days ago`;
  if (days === 0) return "Expires today";
  return days === 1 ? "Expires tomorrow" : `${days} days left`;
}

/** The same email state appears on Home, in the teacher's profile and in the template chooser. */
export function CertificateRenewals({
  items,
  error,
  view = "chooser",
}: {
  items: CertificateItem[];
  error: string | null;
  view?: "chooser" | "home" | "profile";
}) {
  const home = view === "home";
  const profile = view === "profile";
  if (!error && !items.length && view !== "chooser") return null;
  const body = (
    <>
      {error && <p role="alert" className="bg-status-actionBg px-5 py-3 text-sm text-charcoal">{error}</p>}
      {!error && !items.length && <p className="px-5 py-4 text-sm text-charcoal/70">No practising certificates with an expiry date on file.</p>}
      <ul className="divide-y divide-charcoal/10">
        {items.map((item) => (
          <li key={item.staffId} data-certificate-state={item.state} className="flex gap-3 px-5 py-3 text-sm">
            <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.days <= 0 ? "bg-status-action" : item.days <= 14 ? "bg-status-attention" : "bg-lilac-600"}`} />
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <p className="font-medium text-charcoal">
                {!profile && <>{item.name} · </>}
                <span className={item.days <= 0 ? "font-semibold text-status-action" : undefined}>{expiryLabel(item.days)}</span>
              </p>
              <p className="text-charcoal/70">
                {item.category && <>{item.category} · </>}<time dateTime={item.expiry}>{fmtDate(item.expiry)}</time>
                {item.detail && <> · {item.detail}</>}
              </p>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                {item.href && (
                  <Link href={item.href} className={actionClass} prefetch={false}>
                    {item.action}<span className="sr-only"> for {item.name}</span>
                  </Link>
                )}
                {!profile && (
                  <Link href={`/staff/${item.staffId}?tab=qualifications`} className={actionClass} prefetch={false}>
                    View qualifications<span className="sr-only"> for {item.name}</span>
                  </Link>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
  if (home) {
    return (
      <section className="border-t border-charcoal/10" aria-label="Practising certificates">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-charcoal/10 px-5 py-3">
          <h3 className="text-sm font-semibold text-charcoal">Practising certificates · {items.some((item) => item.days < 0) ? "Overdue or due within 60 days" : "Next 60 days"}</h3>
          <Link href={CERTIFICATE_CHOOSER} className={actionClass}>View all renewals</Link>
        </div>
        {body}
      </section>
    );
  }
  return (
    <Panel
      id="certificate-renewals"
      title={profile ? "Practising certificate" : "Practising certificate renewals"}
      description={profile ? undefined : "Choose a teacher to prepare or review their reminder. You can send a test before approving or scheduling it."}
      bodyClassName="border-t border-charcoal/10"
    >
      {body}
    </Panel>
  );
}

/** Home includes overdue records. Profiles show the current expiry, however far away. */
export async function CertificateAlerts({ staffId }: { staffId?: string }) {
  const { items, error } = await getCertificateRenewals();
  const visible = items.filter((item) => staffId ? item.staffId === staffId : item.days <= 60);
  return <CertificateRenewals items={visible} error={error} view={staffId ? "profile" : "home"} />;
}
