"use client";

import { useEffect, useState } from "react";
import { loadPdfJs, STANDARD_FONTS_URL } from "@/components/policies/reader/pdfjs";
import { dayMonth, stamp } from "@/lib/staff-update/words";
import type { SignOff } from "@/lib/staff-update/types";
import { MarkView } from "./mark-view";
import { Back, Note, suPrimary, suSoft } from "./parts";

/** The policy as staff read it, with everyone's signatures at the back: one document to print or save as a PDF. The policy file itself isn't changed. */
export function SignOffPrint({ s, roundId }: { s: SignOff; roundId: string }) {
  const [pages, setPages] = useState<string[] | null>(null), [problem, setProblem] = useState(false), [withPolicy, setWith] = useState(true);
  const pdf = s.file?.mime === "application/pdf" || (!s.file?.mime && /\.pdf$/i.test(s.file?.name ?? "")), image = /^image\/(png|jpe?g)$/.test(s.file?.mime ?? ""), url = `/policies/${s.policyId}/file/${s.versionId}`;
  useEffect(() => {
    let off = false;
    const made: string[] = [];
    (async () => {
      if (!pdf && !image) return setPages([]);
      const res = await fetch(url, { credentials: "same-origin", cache: "no-store" });
      if (!res.ok || (res.headers.get("Content-Type") ?? "").startsWith("text/html")) throw new Error("file");
      const blob = await res.blob();
      if (image) made.push(URL.createObjectURL(blob));
      else {
        const lib = await loadPdfJs(), doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), standardFontDataUrl: STANDARD_FONTS_URL }).promise;
        for (let i = 1; i <= doc.numPages && !off; i++) {
          const page = await doc.getPage(i), base = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: Math.min(3, 1500 / base.width) }), canvas = document.createElement("canvas");
          canvas.width = vp.width; canvas.height = vp.height;
          await page.render({ canvasContext: canvas.getContext("2d")!, viewport: vp }).promise;
          made.push(URL.createObjectURL(await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("page"))), "image/jpeg", 0.9))));
        }
      }
      if (!off) setPages(made);
    })().catch(() => { if (!off) { setProblem(true); setPages([]); } });
    return () => { off = true; made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [url, pdf, image]);
  const show = withPolicy && (pages?.length ?? 0) > 0, kind = s.purpose === "draft_review" ? "Draft" : "Approved";
  return (
    <div className="ie-print flex flex-col gap-4 print:block" data-signoff>
      <div className="flex flex-col gap-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3"><Back href={`/email/staff-update/reviews/${roundId}`}>The review</Back><span className="flex flex-wrap gap-2">{(pages?.length ?? 0) > 0 && <button type="button" className={suSoft} onClick={() => setWith(!withPolicy)} data-signoff-with>{withPolicy ? "Just the sign-off sheet" : "Include the policy"}</button>}<button type="button" className={suPrimary} disabled={withPolicy && pages === null} onClick={() => window.print()} data-signoff-print>{withPolicy && pages === null ? "Getting it ready…" : "Print or save as PDF"}</button></span></div>
        {problem && <Note tone="warn" data-signoff-problem="">The policy couldn&apos;t be loaded just now, so only the sign-off sheet is here. Refresh to try again.</Note>}
        {pages && !pages.length && !problem && <Note>This policy isn&apos;t a PDF, so print it separately and keep this sheet with it.</Note>}
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {show && <div data-signoff-policy>{pages!.map((u, i) => <img key={u} src={u} alt={`Page ${i + 1} of the policy`} className="mb-4 block w-full border border-charcoal/10 bg-white print:mb-0 print:h-auto print:max-h-[268mm] print:border-0 print:object-contain print:[break-after:page]" />)}</div>}
      <article className="rounded-2xl border border-charcoal/10 bg-white p-6 text-[15px] text-charcoal print:border-0 print:p-0 sm:p-10" data-signoff-sheet>
        <p className="text-sm">{s.centre} · Sign-off sheet</p><h2 className="mt-1 text-2xl font-bold">{s.policyTitle}</h2><p>{kind} version {s.version}</p>
        <p className="mt-3">{s.purpose === "draft_review" ? "Each person below signed that they'd read this draft. It doesn't mean they agreed with it, and it isn't the approved policy." : "Each person below signed that they'd read this approved version."}</p>
        {s.signed.length === 0 ? <p className="mt-5 border-t border-charcoal/15 pt-4">Nobody has signed yet.</p> : (
          <table className="mt-5 w-full border-t border-charcoal/20" data-signoff-table><thead><tr className="border-b border-charcoal/20 text-left text-sm"><th className="py-2 pr-4">Name</th><th className="py-2 pr-4">Signature</th><th className="py-2">Signed</th></tr></thead>
            <tbody>{s.signed.map((g) => <tr key={g.no} className="break-inside-avoid border-b border-charcoal/15 align-middle"><td className="py-2 pr-4 font-medium">{g.name}</td><td className="py-2 pr-4"><MarkView mark={g.mark} name={g.name} className="h-12 w-40 max-w-full" /></td><td className="py-2 text-sm">{stamp(g.at)}<span className="block text-charcoal/75">Receipt {g.no} · {g.link ? "private email link" : "own Earlydesk login"}</span></td></tr>)}</tbody></table>)}
        {s.waiting.length > 0 && <p className="mt-4 text-sm"><span className="font-semibold">Still to sign:</span> {s.waiting.join(", ")}</p>}
        <p className="mt-4 text-sm text-charcoal/75">{s.signed.some((g) => g.link) ? "\"Private email link\" means it was signed on the page opened from the link sent to that person's own email address. " : ""}Printed {dayMonth(s.today)} {s.today.slice(0, 4)}.</p>
      </article>
    </div>
  );
}
