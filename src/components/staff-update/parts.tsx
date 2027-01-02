// Small pieces shared by the staff update's screens. Server-safe.
import Link from "next/link";
import { ArrowLeftIcon, InfoIcon } from "@/components/icons";
import { cn } from "@/lib/utils";

const btn = "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
export const suPrimary = `${btn} bg-lilac-700 text-white hover:bg-lilac-700/90`;
export const suSoft = `${btn} bg-lilac-100 text-lilac-700 hover:bg-lilac-200`;
export const suPlain = `${btn} text-lilac-700 underline-offset-4 hover:underline`;
export const suCard = "rounded-2xl border border-charcoal/10 bg-white";
export const suLink = "rounded font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40";
export const suField = "input min-h-[44px] text-base sm:text-sm";
export const suLabel = "mb-1.5 block text-sm font-medium text-charcoal";

export type Tone = "lilac" | "amber" | "green" | "red" | "grey";
const TONE: Record<Tone, string> = { lilac: "bg-lilac-100 text-lilac-700", amber: "bg-[#FFF0CD] text-[#7D5213]", green: "bg-status-readyBg text-[#245843]", red: "bg-status-actionBg text-charcoal", grey: "bg-charcoal/[0.06] text-charcoal" };
export function Pill({ tone = "lilac", children, ...rest }: { tone?: Tone; children: React.ReactNode } & Record<`data-${string}`, string>) {
  return <span className={cn("inline-flex items-center whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold", TONE[tone])} {...rest}>{children}</span>;
}

export function Kpi({ n, of, label, hint, href }: { n: number; of?: number; label: string; hint: string; href?: string }) {
  const body = (
    <>
      <span className="block whitespace-nowrap text-xl font-bold tabular-nums lg:text-2xl tracking-tight text-charcoal">{n}{of !== undefined ? ` of ${of}` : ""}</span>
      <span className="mt-1 block text-[15px] font-semibold text-charcoal">{label}</span>
      <span className="mt-0.5 block text-sm text-charcoal/70">{hint}</span>
    </>
  );
  return href ? <Link href={href} className="block rounded-xl p-3 hover:bg-white/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 sm:p-4" data-kpi={label}>{body}</Link> : <div className="p-3 sm:p-4" data-kpi={label}>{body}</div>;
}
export const KpiBand = ({ children }: { children: React.ReactNode }) => <div className="grid grid-cols-2 gap-1 rounded-2xl bg-lilac-100 p-2 md:grid-cols-4 md:divide-x md:divide-lilac-200">{children}</div>;

export function Note({ tone = "info", children, ...rest }: { tone?: "info" | "warn" | "good" | "bad"; children: React.ReactNode } & Record<`data-${string}`, string>) {
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={cn("flex items-start gap-2 rounded-xl px-4 py-3 text-sm text-charcoal", tone === "warn" ? "bg-status-attentionBg" : tone === "good" ? "bg-status-readyBg" : tone === "bad" ? "bg-status-actionBg" : "bg-lilac-50")} {...rest}>
      <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-charcoal/70" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
export const Back = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <Link href={href} className={cn(suLink, "inline-flex min-h-[44px] items-center gap-1.5 self-start text-sm")}>
    <ArrowLeftIcon className="h-4 w-4" /> {children}
  </Link>
);

/** Before the database update, or when a read fails: say which, never show an empty page. */
export function NotReady({ kind, staff = false }: { kind: "setup" | "failed" | "missing"; staff?: boolean }) {
  return (
    <div className={cn(suCard, "p-6")} data-su-state={kind}>
      <h2 className="text-lg font-semibold text-charcoal">{kind === "setup" ? "The staff update isn't switched on yet" : kind === "missing" ? "Not found" : "This couldn't be loaded"}</h2>
      <p className="mt-1 text-sm text-charcoal/75">
        {kind === "setup" ? (staff ? "Your manager needs to finish setting it up." : "It needs database update 0167 to be run first. Nothing has been sent or changed.") : kind === "missing" ? "It may have been removed, or the link isn't for this login." : "Nothing has been lost. Check your connection and refresh the page."}
      </p>
    </div>
  );
}
