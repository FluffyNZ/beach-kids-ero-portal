import Link from "next/link";
import { SHEET_NOTICING, SHEET_PROMPTS, WHAKATAUKI, WHANAU_PROMPT, ieDateTime } from "@/lib/evaluation/constants";
import { ERO_FIELDS } from "@/lib/evaluation/outputs";
import type { IeOk, IeOutput } from "@/lib/evaluation/types";
import { PrintButton } from "./print-button";

/** One printable A4 page for kaiako. No names, no examples from the rooms. */
export function DiscussionSheet({ s, back }: { s: IeOk; back: string }) {
  const e = s.evaluation!;
  const roomNames = new Set(s.rooms.map((r) => r.name));
  const prompts = SHEET_PROMPTS.map((x) => ({ ...x, room: roomNames.has(x.room) ? x.room : "One room" }));
  return (
    <div className="ie-font ie-print mx-auto flex max-w-[190mm] flex-col gap-4" data-ie-sheet>
      <div className="ie-no-print flex flex-wrap items-center justify-between gap-2">
        <Link href={back} className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">Back</Link>
        <PrintButton label="Print sheet" />
      </div>
      <article className="flex flex-col gap-4 rounded-[1.25rem] border border-charcoal/10 bg-white p-6 print:rounded-none print:border-0 print:p-0">
        <header>
          <p className="text-xs font-semibold uppercase tracking-wide text-lilac-700">Our evaluation · {e.theme_title}</p>
          <h1 className="mt-1 text-2xl font-bold leading-tight text-charcoal">{e.short_question}</h1>
        </header>
        <section>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-charcoal/70">In our rooms</h2>
          <ul className="mt-2 grid gap-2 sm:grid-cols-3 print:grid-cols-3">
            {prompts.map((p) => (
              <li key={p.prompt} className="rounded-xl bg-lilac-100 p-3 text-sm print:bg-white print:ring-1 print:ring-charcoal/20">
                <span className="block text-xs font-semibold text-lilac-700">{p.room}</span>
                {p.prompt}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-charcoal/65">Examples to get you thinking, not real children.</p>
        </section>
        <section>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-charcoal/70">When you notice something</h2>
          <ol className="mt-2 list-decimal pl-5 text-[15px]">
            {SHEET_NOTICING.map((q) => <li key={q} className="mb-1">{q}</li>)}
          </ol>
          <div className="mt-2 h-28 rounded-xl border border-dashed border-charcoal/25" aria-hidden="true" />
        </section>
        <section>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-charcoal/70">Ask whānau</h2>
          <p className="mt-1 text-[15px]">&ldquo;{WHANAU_PROMPT}&rdquo;</p>
        </section>
        <footer className="mt-2 border-t border-charcoal/10 pt-3 text-center">
          <p className="text-base font-semibold" lang="mi">{WHAKATAUKI.reo}</p>
          <p className="text-sm text-charcoal/75">{WHAKATAUKI.en}</p>
          <p className="mt-2 text-xs text-charcoal/60">Leave out names and identifying details when you write things down.</p>
        </footer>
      </article>
    </div>
  );
}

/** The ERO summary on A4: exactly what's saved, marked draft or approved. */
export function EroSummaryPrint({ s, o, back }: { s: IeOk; o: IeOutput | null; back: string }) {
  if (!o) {
    return (
      <div className="mx-auto max-w-xl rounded-[1.25rem] border border-charcoal/10 bg-white p-6">
        <p className="font-semibold">No ERO summary saved yet.</p>
        <Link href={back} className="mt-2 inline-block text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">Back to Outputs</Link>
      </div>
    );
  }
  return (
    <div className="ie-font ie-print mx-auto flex max-w-[190mm] flex-col gap-4" data-ie-summary-print>
      <div className="ie-no-print flex flex-wrap items-center justify-between gap-2">
        <Link href={back} className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">Back to Outputs</Link>
        <PrintButton label="Print" />
      </div>
      <article className="flex flex-col gap-4 rounded-[1.25rem] border border-charcoal/10 bg-white p-6 print:rounded-none print:border-0 print:p-0">
        <header className="border-b border-charcoal/10 pb-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-lilac-700">Beach Kids Waihī · Internal evaluation summary</p>
          <h1 className="mt-1 text-2xl font-bold">{String(o.content.focus ?? s.evaluation?.theme_title ?? "")}</h1>
          <p className="mt-1 text-sm text-charcoal/75" data-ie-print-status>
            Version {o.version} · {o.status === "approved" ? `Approved by ${o.approvedBy}, ${ieDateTime(o.approvedAt)}` : "Draft — not approved"}
            {o.interim ? " · Interim report" : ""}
          </p>
        </header>
        {ERO_FIELDS.filter((f) => f.key !== "focus" && String(o.content[f.key] ?? "").trim()).map((f) => (
          <section key={f.key} className="break-inside-avoid">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-charcoal/70">{f.label}</h2>
            <p className="mt-1 whitespace-pre-line text-[14.5px] leading-relaxed">{String(o.content[f.key])}</p>
          </section>
        ))}
      </article>
    </div>
  );
}
