"use client";

export function PrintButton({ label }: { label: string }) {
  return (
    <button type="button" className="btn-primary min-h-[44px]" onClick={() => window.print()} data-ie-print>
      {label}
    </button>
  );
}
