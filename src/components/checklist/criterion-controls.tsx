"use client";

import { useState } from "react";
import { updateComplianceStatus, updateEvidenceStatus } from "@/lib/actions/criteria";
import { ChoiceAutosave, type ChoiceOption } from "./choice-autosave";
import type { ComplianceStatus, EvidenceStatusValue } from "@/lib/supabase/database.types";

const ASSESSMENT_OPTIONS: ChoiceOption<ComplianceStatus>[] = [
  { value: "not_assessed", label: "Not assessed", tone: "neutral" },
  { value: "yes", label: "Yes — met", tone: "ready" },
  { value: "no", label: "No — not met", tone: "action" },
  { value: "unsure", label: "Unsure", tone: "attention" },
  { value: "na", label: "N/A — doesn’t apply", tone: "neutral" },
];

const EVIDENCE_OPTIONS: ChoiceOption<EvidenceStatusValue>[] = [
  { value: "missing", label: "Missing", tone: "action" },
  { value: "partial", label: "Partial", tone: "attention" },
  { value: "ready", label: "Ready", tone: "ready" },
  { value: "not_required", label: "Not required", tone: "neutral" },
];

/** "Is this criterion met?" — only ever changed here, by a person. */
export function AssessmentChoice({ criterionId, criterionCode, value }: { criterionId: string; criterionCode: string; value: ComplianceStatus }) {
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <ChoiceAutosave
        legend="Is this criterion met?"
        value={value}
        options={ASSESSMENT_OPTIONS}
        onSave={(next) => updateComplianceStatus(criterionId, criterionCode, next)}
        onSaved={(next) => setNote(next === "na" ? "Marked N/A, so the evidence status has also been set to Not required (the existing checklist rule)." : null)}
      />
      {note && (
        <p role="status" className="rounded-lg bg-lilac-50 px-3 py-2 text-sm text-charcoal">
          {note}
        </p>
      )}
      <p className="text-xs text-charcoal/60">Only changed here. Uploading evidence or completing tasks never changes the assessment.</p>
    </div>
  );
}

/** The evidence status the manager records — separate from the files linked below. */
export function EvidenceStatusChoice({
  criterionId,
  criterionCode,
  value,
  linkedFiles,
}: {
  criterionId: string;
  criterionCode: string;
  value: EvidenceStatusValue;
  linkedFiles: number;
}) {
  const mismatch = linkedFiles > 0 && value === "missing";
  return (
    <div className="flex flex-col gap-2">
      <ChoiceAutosave
        legend="Evidence status"
        value={value}
        options={EVIDENCE_OPTIONS}
        onSave={(next) => updateEvidenceStatus(criterionId, criterionCode, next)}
      />
      {mismatch ? (
        <p className="rounded-lg bg-status-attentionBg px-3 py-2 text-sm text-charcoal">
          {linkedFiles} file{linkedFiles === 1 ? " is" : "s are"} linked, but the evidence status is still Missing. Update it if the files cover this criterion.
        </p>
      ) : (
        <p className="text-xs text-charcoal/60">Set this yourself once the files cover the requirement — adding a file doesn’t change it.</p>
      )}
    </div>
  );
}
