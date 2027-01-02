"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeftIcon } from "@/components/icons";
import { PolicyReader } from "@/components/policies/reader/policy-reader";
import { fileKindOf } from "@/lib/policies/reader";
import type { MyReview } from "@/lib/staff-update/types";
import { suLink } from "./parts";
import { useSu } from "./su-context";
import { cn } from "@/lib/utils";

/** The exact version someone was asked to read, and the approved copy beside it when that's allowed. */
export function MyReader({ id, title, version, draft, compare, start, changed, file, compareFile }: { file: MyReview["file"]; compareFile: MyReview["compareFile"]; id: string; title: string; version: number; draft: boolean; compare: number | null; start: "assigned" | "compare"; changed: string }) {
  const [which, setWhich] = useState(compare ? start : "assigned"), su = useSu(), url = su.file(id, which), mine = which === "assigned", f = mine ? file : compareFile;
  return (
    <div className="flex flex-col gap-4" data-my-reader={which}>
      <Link href={su.review(id)} className={cn(suLink, "inline-flex min-h-[44px] items-center gap-1.5 self-start text-[15px]")} data-my-back><ArrowLeftIcon className="h-4 w-4" /> Back to my review</Link>
      <h1 className="break-words text-2xl font-bold tracking-tight text-charcoal">{title}</h1>
      {compare && <div role="group" aria-label="Which copy" className="flex flex-wrap gap-1 self-start rounded-xl bg-charcoal/[0.06] p-1">{([["assigned", `Draft, version ${version}`], ["compare", `Approved, version ${compare}`]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={which === k} onClick={() => setWhich(k)} className={cn("min-h-[44px] rounded-lg px-4 text-[15px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40", which === k ? "bg-white text-charcoal shadow-sm" : "text-charcoal/75")} data-my-copy={k}>{l}</button>)}</div>}
      <p role="status" className="text-[15px] text-charcoal/85">{mine ? (draft ? "A draft for feedback. It isn't the procedure staff use yet." : "The approved policy.") : "The approved copy. This is what staff use now."}{changed && compare ? ` What changed: ${changed}` : ""}</p>
      <PolicyReader key={which} fileUrl={url} downloadUrl={`${url}?download=1`} kind={f ? fileKindOf({ originalFilename: f.name, mimeType: f.mime }) : "other"} filename={`${title} version ${mine ? version : compare}`} tag={mine ? { label: `${draft ? "Draft" : "Approved"} · Version ${version}`, tone: draft ? "draft" : "approved" } : { label: `Approved · Version ${compare}`, tone: "approved" }} notice={mine && draft ? "Awaiting a decision" : ""} active />
      <p className="text-[15px] text-charcoal/80">Trouble opening it? <a href={url} target="_blank" rel="noopener noreferrer" className={suLink}>Open the document in a new tab</a>, or ask for a paper copy. Reading it here doesn&apos;t sign it.</p>
    </div>
  );
}
