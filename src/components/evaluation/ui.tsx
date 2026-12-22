"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

type Res = { ok: true } | { ok: false; error: string; conflict?: boolean };

/** Runs a server action, shows its error in words, and refreshes on success. */
export function useRun() {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  async function run<T extends Res>(tag: string, fn: () => Promise<T>, okMessage?: string): Promise<T | null> {
    setBusy(tag);
    setError(null);
    setDone(null);
    let r: T;
    try {
      r = await fn();
    } catch {
      setBusy(null);
      setError("That didn't go through. Check your connection and try again.");
      return null;
    }
    setBusy(null);
    if (!r.ok) {
      setError((r as any).error);
      return r;
    }
    if (okMessage) setDone(okMessage);
    router.refresh();
    return r;
  }
  return { busy, error, done, run, setError, setDone };
}

export function Messages({ error, done }: { error: string | null; done?: string | null }) {
  return (
    <>
      {error && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-4 py-2 text-sm font-medium text-charcoal" data-ie-error>
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="rounded-xl bg-status-readyBg px-4 py-2 text-sm text-charcoal" data-ie-done-msg>
          {done}
        </p>
      )}
    </>
  );
}

export function TA({ id, label, value, onChange, hint, rows = 3, className, optional, ...rest }: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: string; rows?: number; className?: string; optional?: boolean } & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value">) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={id} className="text-sm font-medium text-charcoal">
        {label} {optional && <span className="font-normal text-charcoal/60">(Optional)</span>}
      </label>
      {hint && <p className="text-xs text-charcoal/70">{hint}</p>}
      <textarea id={id} rows={rows} className="input text-[15px]" value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
    </div>
  );
}

export function TI({ id, label, value, onChange, hint, type = "text", className, optional, ...rest }: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: string; type?: string; className?: string; optional?: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "type">) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={id} className="text-sm font-medium text-charcoal">
        {label} {optional && <span className="font-normal text-charcoal/60">(Optional)</span>}
      </label>
      {hint && <p className="text-xs text-charcoal/70">{hint}</p>}
      <input id={id} type={type} className="input text-[15px]" value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
    </div>
  );
}

export function Sel({ id, label, value, onChange, options, hint, className, placeholder }: { id: string; label: string; value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string }>; hint?: string; className?: string; placeholder?: string }) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={id} className="text-sm font-medium text-charcoal">{label}</label>
      {hint && <p className="text-xs text-charcoal/70">{hint}</p>}
      <select id={id} className="input text-[15px]" value={value} onChange={(e) => onChange(e.target.value)}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  );
}

export const panel = "rounded-[1.25rem] border border-charcoal/10 bg-white p-4 sm:p-5";
export const newKey = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
      });
