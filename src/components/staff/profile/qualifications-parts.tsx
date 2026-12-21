"use client";

import Link from "next/link";
import { PlusIcon, ChevronRightIcon } from "@/components/icons";
import { requestUpload } from "./documents-workspace";
import { ProfileTargetButton } from "./profile-nav";

/** Opens the teaching qualification form (the Teaching qualifications card's own Add). */
export function AddQualificationButton() {
  return (
    <button
      type="button"
      className="btn-primary min-h-[44px]"
      onClick={() => {
        const panel = document.getElementById("panel-teaching-qualifications");
        panel?.scrollIntoView({ behavior: "smooth", block: "start" });
        panel?.querySelector<HTMLButtonElement>("[data-qual-add]")?.click();
      }}
      data-add-qualification
    >
      <PlusIcon className="h-4 w-4" />
      Add qualification
    </button>
  );
}

export function FirstAidActions({ hasFile, bookHref = null }: { hasFile: boolean; bookHref?: string | null }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-charcoal/10 px-5 py-3.5 sm:px-6">
      {hasFile ? (
        <ProfileTargetButton variant="link" target={{ kind: "tab", tab: "qualifications", anchor: "doc-slot-first_aid" }}>
          View certificate
          <ChevronRightIcon className="h-4 w-4" />
        </ProfileTargetButton>
      ) : (
        <span />
      )}
      <span className="flex flex-wrap gap-2">
        {bookHref && (
          <Link href={bookHref} className="btn-secondary min-h-[40px] px-3 py-1.5 text-sm" data-first-aid-book>
            Book first aid
          </Link>
        )}
        <button type="button" className="btn-secondary min-h-[40px] px-3 py-1.5 text-sm" onClick={() => requestUpload("first_aid")} data-first-aid-upload>
          {hasFile ? "Add new version" : "Upload certificate"}
        </button>
      </span>
    </div>
  );
}
