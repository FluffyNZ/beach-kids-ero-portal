"use client";

import { useEffect, useRef } from "react";
import { Modal as Base } from "@/components/ui/modal";

/** The shared modal, with the keyboard kept inside it and handed back to the button that opened it. */
export function Modal(props: React.ComponentProps<typeof Base>) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null, box = ref.current?.closest<HTMLElement>("[role=dialog]");
    if (!box) return;
    const stops = () => Array.from(box.querySelectorAll<HTMLElement>("a[href],button,input,select,textarea,summary")).filter((e) => !(e as HTMLButtonElement).disabled && e.offsetParent !== null);
    box.tabIndex = -1;
    box.style.outline = "none";
    box.focus();
    const tab = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const s = stops(), at = document.activeElement;
      if (!s.length) return;
      if (e.shiftKey && (at === s[0] || at === box)) { e.preventDefault(); s[s.length - 1].focus(); }
      else if (!e.shiftKey && at === s[s.length - 1]) { e.preventDefault(); s[0].focus(); }
    };
    box.addEventListener("keydown", tab);
    return () => { box.removeEventListener("keydown", tab); if (from?.isConnected) from.focus(); };
  }, []);
  return <Base {...props}><div ref={ref}>{props.children}</div></Base>;
}
