"use client";

/** Opens the browser's print dialog, where "Save as PDF" exports the page.
 * Secondary by default; a page whose main action is printing can ask for
 * the primary (charcoal) style. */
export function PrintButton({ variant = "secondary" }: { variant?: "primary" | "secondary" }) {
  return (
    <button type="button" className={`${variant === "primary" ? "btn-primary" : "btn-secondary"} print:hidden`} onClick={() => window.print()}>
      Print / Save as PDF
    </button>
  );
}
