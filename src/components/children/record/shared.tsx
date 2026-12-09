"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/** One short section of the enrolment record. */
export function RecordSection({
  id,
  title,
  description,
  status,
  children,
}: {
  id: string;
  title: string;
  description?: React.ReactNode;
  status?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 rounded-2xl border border-charcoal/10 bg-white">
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-charcoal/10 px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-base font-semibold text-charcoal">
            {title}
          </h2>
          {description && <p className="mt-0.5 text-sm text-charcoal/70">{description}</p>}
        </div>
        {status}
      </header>
      <div className="px-4 py-4 sm:px-5">{children}</div>
    </section>
  );
}

export function Field({ label, htmlFor, hint, children, className }: { label: string; htmlFor?: string; hint?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label className="label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-charcoal/70">{hint}</p>}
    </div>
  );
}

/** Pick several from a list, or write in your own. */
export function TagPicker({
  id,
  label,
  options,
  value,
  onChange,
  writeInLabel,
}: {
  id: string;
  label: string;
  options: readonly string[];
  value: string[];
  onChange: (next: string[]) => void;
  writeInLabel: string;
}) {
  const [other, setOther] = useState("");
  const has = (v: string) => value.some((x) => x.toLowerCase() === v.toLowerCase());
  const toggle = (v: string) => onChange(has(v) ? value.filter((x) => x.toLowerCase() !== v.toLowerCase()) : [...value, v]);
  const extras = value.filter((v) => !options.some((o) => o.toLowerCase() === v.toLowerCase()));
  const addOther = () => {
    const t = other.replace(/\s+/g, " ").trim();
    if (t && !has(t)) onChange([...value, t]);
    setOther("");
  };
  return (
    <fieldset className="flex flex-col gap-2" data-tag-picker={id}>
      <legend className="label">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {[...options, ...extras].map((o) => {
          const on = has(o);
          return (
            <button
              key={o}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(o)}
              className={cn(
                "min-h-[36px] rounded-full border px-3 text-sm",
                on ? "border-lilac-300 bg-lilac-100 font-medium text-charcoal" : "border-charcoal/15 bg-white text-charcoal/80 hover:bg-lilac-50"
              )}
            >
              {on && <span aria-hidden="true">✓ </span>}
              {o}
            </button>
          );
        })}
      </div>
      <div className="flex max-w-md gap-2">
        <input
          id={`${id}-other`}
          className="input"
          value={other}
          placeholder={writeInLabel}
          aria-label={writeInLabel}
          onChange={(e) => setOther(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addOther();
            }
          }}
        />
        <button type="button" className="btn-secondary shrink-0" onClick={addOther} disabled={!other.trim()}>
          Add
        </button>
      </div>
    </fieldset>
  );
}

export function Toggle({ id, label, hint, checked, disabled, onChange }: { id: string; label: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label htmlFor={id} className={cn("flex items-start gap-2.5 text-sm", disabled ? "text-charcoal/40" : "text-charcoal")}>
      <input id={id} type="checkbox" className="mt-0.5 h-4 w-4" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint && <span className="block text-xs text-charcoal/60">{hint}</span>}
      </span>
    </label>
  );
}

export function Notice({ tone = "neutral", children }: { tone?: "neutral" | "error" | "ok" | "attention"; children: React.ReactNode }) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-xl px-3.5 py-2.5 text-sm text-charcoal",
        tone === "error" ? "bg-status-actionBg" : tone === "ok" ? "bg-status-readyBg" : tone === "attention" ? "bg-status-attentionBg" : "bg-canvas"
      )}
    >
      {children}
    </div>
  );
}

export const NZ_DATE = new Intl.DateTimeFormat("en-NZ", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : NZ_DATE.format(d);
}
