"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

const CHOICES = [
  { href: "/email/compose", label: "Quick email", hint: "Plain text for everyday messages" },
  { href: "/email/design", label: "Design email", hint: "Logo, photos, headings and sections" },
  { href: "/email/templates", label: "Use a template", hint: "Start from a saved email or design" },
];

/** "New email": Quick email, Design email or Use a template. */
export function NewEmailMenu() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button type="button" className="btn-primary" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-new-email>
        New email ▾
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-40 mt-1 w-72 rounded-xl border border-charcoal/10 bg-white p-1.5 shadow-cardHover">
          {CHOICES.map((c) => (
            <Link key={c.href} href={c.href} role="menuitem" className="block rounded-lg px-3 py-2 hover:bg-lilac-50" onClick={() => setOpen(false)}>
              <span className="block text-sm font-medium text-charcoal">{c.label}</span>
              <span className="block text-xs text-charcoal/60">{c.hint}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
