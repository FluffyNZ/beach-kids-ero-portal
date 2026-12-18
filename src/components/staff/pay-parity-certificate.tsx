import type { PpTeacher } from "@/lib/data/pay-parity";
import { fmtPayDate } from "@/lib/payroll/format";

/** The practising certificate beside the step, for reference only: it never changes the step or pay. */
export function CertificateNote({ c }: { c: PpTeacher["certificate"] }) {
  if (!c) return null;
  const when = c.expiry ? `${c.state === "expired" ? "expired" : "expires"} ${fmtPayDate(c.expiry)}` : "no expiry on file";
  return (
    <span className="block text-xs text-charcoal/60" data-pp-certificate={c.state}>
      {c.label} · {when}
      {c.state === "expired" ? " · expired" : c.state === "expiring" ? " · expiring soon" : ""}
      {c.awaiting ? (c.source === "notes" ? " · from notes" : " · awaiting verification") : ""}
    </span>
  );
}
