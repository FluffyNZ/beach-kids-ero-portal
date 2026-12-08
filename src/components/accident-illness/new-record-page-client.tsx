"use client";

import { useState } from "react";
import { PhotoBatchImportPanel } from "./photo-batch-import-panel";
import { RecordForm } from "./record-form";
import type { ChildMember, RosterRoom, StaffMember } from "@/lib/types";

export function NewRecordPageClient({
  allChildren,
  rooms,
  staff,
}: {
  allChildren: ChildMember[];
  rooms: RosterRoom[];
  staff: StaffMember[];
}) {
  const [showManualForm, setShowManualForm] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <PhotoBatchImportPanel allChildren={allChildren} rooms={rooms} staff={staff} />

      {showManualForm ? (
        <section aria-labelledby="ai-manual" className="card p-4 sm:p-5">
          <h2 id="ai-manual" className="mb-3 text-base font-semibold text-charcoal">
            Fill in by hand
          </h2>
          <RecordForm allChildren={allChildren} rooms={rooms} staff={staff} />
        </section>
      ) : (
        <button
          type="button"
          onClick={() => setShowManualForm(true)}
          className="btn-secondary self-start"
        >
          Or fill one in by hand instead
        </button>
      )}
    </div>
  );
}
