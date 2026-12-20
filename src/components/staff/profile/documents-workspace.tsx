"use client";

import { useEffect, useState } from "react";
import { SearchIcon, UploadIcon, LockIcon } from "@/components/icons";
import { RequiredDocumentsPanel } from "@/components/staff/required-documents-panel";
import { STAFF_DOCUMENT_GROUPS, type DocFilter } from "@/lib/documents/staff-categories";
import { cn } from "@/lib/utils";

type PanelProps = Omit<React.ComponentProps<typeof RequiredDocumentsPanel>, "filter" | "showOptionalAdd">;

/** Ask the documents list to open its upload window for a category (or for any category). */
export function requestUpload(category?: string) {
  window.dispatchEvent(category ? new CustomEvent("staff-doc-upload", { detail: category }) : new Event("staff-doc-add"));
}

export function UploadButton({ category, children, variant = "primary", className }: { category?: string; children: React.ReactNode; variant?: "primary" | "secondary" | "link"; className?: string }) {
  return (
    <button
      type="button"
      onClick={() => requestUpload(category)}
      className={cn(
        variant === "primary" ? "btn-primary min-h-[44px]" : variant === "secondary" ? "btn-secondary min-h-[40px] px-3 py-1.5 text-sm" : "inline-flex items-center gap-1 text-sm font-semibold text-lilac-700 hover:underline max-sm:min-h-[44px]",
        className
      )}
      data-upload-request={category ?? "any"}
    >
      {variant !== "link" && <UploadIcon className="h-4 w-4" />}
      {children}
    </button>
  );
}

/** Turns on the Missing filter and brings the list into view. */
export function ShowMissingButton({ children }: { children: React.ReactNode }) {
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 text-sm font-semibold text-lilac-700 hover:underline max-sm:min-h-[44px]"
      onClick={() => {
        window.dispatchEvent(new Event("staff-doc-show-missing"));
        document.getElementById("panel-documents")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }}
      data-show-missing
    >
      {children}
    </button>
  );
}

/** Documents: find a document, filter by group or missing, add one, and the full list. */
export function DocumentsWorkspace({ panel, missingCount, side, restricted }: { panel: PanelProps; missingCount: number; side: React.ReactNode; restricted: boolean }) {
  const [filter, setFilter] = useState<DocFilter>({ query: "", group: "all", missingOnly: false });
  useEffect(() => {
    const on = () => setFilter({ query: "", group: "all", missingOnly: true });
    window.addEventListener("staff-doc-show-missing", on);
    return () => window.removeEventListener("staff-doc-show-missing", on);
  }, []);
  return (
    <div className="flex flex-col gap-5" data-documents-workspace>
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
        <label className="relative block sm:w-72">
          <span className="sr-only">Find a document</span>
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal/50" />
          <input
            type="search"
            className="input min-h-[44px] pl-9"
            placeholder="Find a document"
            value={filter.query}
            onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
            data-doc-search
          />
        </label>
        <div className="flex gap-2.5">
          <label className="block flex-1 sm:flex-none">
            <span className="sr-only">Category</span>
            <select className="input min-h-[44px] sm:w-56" value={filter.group} onChange={(e) => setFilter((f) => ({ ...f, group: e.target.value }))} data-doc-group>
              <option value="all">All categories</option>
              {STAFF_DOCUMENT_GROUPS.map((g) => (
                <option key={g.key} value={g.key}>
                  {g.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            aria-pressed={filter.missingOnly}
            onClick={() => setFilter((f) => ({ ...f, missingOnly: !f.missingOnly }))}
            className={cn("btn-secondary min-h-[44px] shrink-0 px-3.5", filter.missingOnly && "border-lilac-700 bg-lilac-50 text-lilac-700")}
            data-doc-missing-filter
          >
            Missing · {missingCount}
          </button>
        </div>
        <UploadButton className="sm:ml-auto">
          <span className="sr-only sm:not-sr-only">Add document</span>
          <span className="sm:hidden">Add document</span>
        </UploadButton>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <section id="panel-documents" className="scroll-mt-6 rounded-[1.25rem] border border-charcoal/10 bg-white px-5 py-5 sm:px-6" aria-label="Staff records" data-staff-records>
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-lg font-semibold text-charcoal">Staff records</h2>
            <span className="text-sm text-charcoal/60">Required first</span>
          </div>
          <RequiredDocumentsPanel {...panel} filter={filter} showOptionalAdd={false} />
        </section>
        <div className="flex flex-col gap-5">{side}</div>
      </div>

      <p className="flex items-start gap-1.5 text-sm text-charcoal/70">
        <LockIcon className="mt-0.5 h-4 w-4 shrink-0" />
        {restricted ? "Contracts and safety checking records are restricted to admin logins, so they aren't listed for your account. " : "Restricted records keep their existing access rules. "}A file on record doesn&apos;t prove it has been reviewed.
      </p>
    </div>
  );
}

