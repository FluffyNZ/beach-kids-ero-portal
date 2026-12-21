"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRightIcon, MailIcon } from "@/components/icons";
import { initials } from "@/lib/first-aid/booking";
import { cn } from "@/lib/utils";

/** The page's breadcrumb: Staff › Qualifications › First aid. */
export function FirstAidCrumbs({ staffId }: { staffId: string | null }) {
  return (
    <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-[13px] text-charcoal/60" data-first-aid-crumbs>
      <Link href="/staff" className="hover:text-charcoal hover:underline">Staff</Link>
      <ChevronRightIcon className="h-3.5 w-3.5" />
      {staffId ? <Link href={`/staff/${staffId}?tab=qualifications`} className="hover:text-charcoal hover:underline">Qualifications</Link> : <span>Qualifications</span>}
      <ChevronRightIcon className="h-3.5 w-3.5" />
      {staffId ? (
        <Link href={`/staff/${staffId}?tab=qualifications#panel-first-aid`} className="font-medium text-lilac-700 hover:underline">First aid</Link>
      ) : (
        <span className="font-medium text-lilac-700">First aid</span>
      )}
    </nav>
  );
}

/** Initials in a soft circle: lilac for the first person, mint for the second. */
export function PersonDot({ name, second = false, className }: { name: string; second?: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
        second ? "bg-[#E3F1EA] text-[#2F6B4F]" : "bg-[#ECE7F6] text-[#5B4A94]",
        className
      )}
    >
      {initials(name)}
    </span>
  );
}

/** Michelle | Samantha: which person's email is shown. */
export function PersonSwitch({ people, value, onChange, className }: { people: Array<{ id: string; label: string }>; value: string; onChange: (id: string) => void; className?: string }) {
  return (
    <div role="tablist" aria-label="Whose email" className={cn("inline-flex rounded-xl bg-[#ECE9F2] p-1", className)} data-person-switch>
      {people.map((p) => (
        <button
          key={p.id}
          type="button"
          role="tab"
          aria-selected={value === p.id}
          onClick={() => onChange(p.id)}
          className={cn(
            "min-h-[36px] min-w-[5.5rem] flex-1 rounded-[10px] px-4 text-[13px] font-semibold transition-colors",
            value === p.id ? "bg-white text-charcoal shadow-[0_1px_2px_rgba(41,39,53,0.12)]" : "text-charcoal/55 hover:text-charcoal"
          )}
          data-person-tab={p.id}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

/** "✉ Email preview". */
export function PreviewHeading() {
  return (
    <p className="flex items-center gap-2 text-[15px] font-semibold text-charcoal">
      <MailIcon className="h-[18px] w-[18px]" />
      Email preview
    </p>
  );
}

/** The email exactly as rendered for sending, in a frame that grows to fit it. */
export function EmailFrame({ html, title }: { html: string; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(900);
  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    const fit = () => {
      const doc = frame.contentDocument;
      if (doc?.body) setHeight(Math.max(400, Math.ceil(doc.documentElement.scrollHeight)));
    };
    frame.addEventListener("load", fit);
    const t = setTimeout(fit, 150);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
    if (ro) ro.observe(frame);
    return () => { frame.removeEventListener("load", fit); clearTimeout(t); ro?.disconnect(); };
  }, [html]);
  return <iframe ref={ref} title={title} srcDoc={html} sandbox="allow-same-origin" className="block w-full rounded-2xl border-0 bg-transparent" style={{ height }} data-first-aid-email />;
}
