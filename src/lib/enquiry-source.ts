import type { EnquiryReportedSource } from "@/lib/types";

// How a family SAYS they heard about Beach Kids, as recorded by staff when
// the enquiry comes in. This is the family's own answer — not tracking.
// Earlydesk doesn't track links or visits automatically, so nothing here
// claims a post "caused" an enquiry.

export const ENQUIRY_SOURCES: { value: EnquiryReportedSource; label: string }[] = [
  { value: "facebook", label: "Facebook" },
  { value: "instagram", label: "Instagram" },
  { value: "google", label: "Google or another website" },
  { value: "word_of_mouth", label: "Friends, family or word of mouth" },
  { value: "drove_past", label: "Saw the centre" },
  { value: "other", label: "Something else" },
];

export function enquirySourceLabel(value: EnquiryReportedSource | null | undefined): string | null {
  if (!value) return null;
  return ENQUIRY_SOURCES.find((s) => s.value === value)?.label ?? null;
}
