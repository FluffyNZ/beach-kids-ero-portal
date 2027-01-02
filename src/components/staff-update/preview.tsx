"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { copyFor } from "@/lib/staff-update/copy";
import { readingMinutes, renderStaffUpdate } from "@/lib/staff-update/render";
import type { Snapshot } from "@/lib/staff-update/types";
import { cn } from "@/lib/utils";

/** The real email in a frame: the same rendering as a test and the send. Its links do nothing here. */
export function EmailFrame({ html, width, title }: { html: string; width: number | "full"; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [h, setH] = useState(700);
  const size = () => {
    const d = ref.current?.contentDocument;
    if (d?.body) setH(Math.max(300, d.body.scrollHeight));
  };
  useEffect(() => {
    const t = setTimeout(size, 400);
    return () => clearTimeout(t);
  }, [html, width]);
  return <iframe ref={ref} title={title} srcDoc={html.replace("<head>", '<head><base target="_blank">').replace("</style></head>", "a{pointer-events:none}html{overflow:hidden}</style></head>")} sandbox="allow-same-origin" onLoad={size} style={{ height: h, width: width === "full" ? "100%" : width, maxWidth: "100%" }} className="mx-auto block border-0 bg-canvas" data-su-frame />;
}

export function useCopy(snap: Snapshot, personId: string) {
  return useMemo(() => {
    const p = snap.people.find((x) => x.staffId === personId) ?? snap.people[0] ?? { staffId: "none", name: "A kaiako", hasLogin: true, rooms: [], roles: [], assigned: Object.fromEntries(snap.rounds.map((r) => [r.id, "preview"])) };
    return renderStaffUpdate(copyFor(snap, p), { preview: true, assetBase: typeof window === "undefined" ? undefined : `${window.location.origin}${window.location.pathname.endsWith(".html") ? window.location.pathname.replace(/\/[^/]*$/, "") : ""}/email` });
  }, [snap, personId]);
}

/** Preview as kaiako: any recipient's own copy, on a phone or a computer. Looking never signs or sends. */
export function PreviewPanel({ snap, compact = false }: { snap: Snapshot; compact?: boolean }) {
  const [person, setPerson] = useState(""), [view, setView] = useState<"phone" | "desktop" | "text">("phone");
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const m = useCopy(snap, person);
  const without = snap.rounds.length > 0 && snap.people.some((p) => !Object.keys(p.assigned).length);
  return (
    <div className="flex flex-col gap-3" data-su-preview>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="min-w-0 flex-1 basis-44">
          <span className="mb-1 block text-xs font-medium text-charcoal/70">See it as</span>
          <select className="input min-h-[44px] sm:min-h-0" value={person || snap.people[0]?.staffId || ""} onChange={(e) => setPerson(e.target.value)} data-su-preview-person>
            {snap.people.length === 0 && <option value="">A kaiako</option>}
            {snap.people.map((p) => <option key={p.staffId} value={p.staffId}>{p.name}{snap.rounds.length && !Object.keys(p.assigned).length ? " (no review)" : ""}{p.hasLogin ? "" : " (no login)"}</option>)}
          </select>
        </label>
        <div role="group" aria-label="Preview size" className="flex rounded-xl bg-charcoal/[0.06] p-1">
          {(["phone", "desktop", "text"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cn("min-h-[40px] rounded-lg px-3 text-sm font-medium sm:min-h-[32px]", view === v ? "bg-white text-charcoal shadow-sm" : "text-charcoal/70")} data-su-view={v}>{v === "phone" ? "Phone" : v === "desktop" ? "Computer" : "Text"}</button>
          ))}
        </div>
      </div>
      <p className="text-sm text-charcoal/70">
        <span className="font-medium text-charcoal">{m.subject || "(no subject yet)"}</span> · about {readingMinutes(m.text)} min to read{without && !compact ? " · some people have no review to do" : ""}
      </p>
      <div className={cn("overflow-auto rounded-2xl border border-charcoal/10 bg-canvas", compact ? "max-h-[70vh]" : "max-h-[65vh]")}>
        {!mounted ? null : view === "text" ? <pre className="whitespace-pre-wrap break-words p-4 font-sans text-sm text-charcoal">{m.text}</pre> : <EmailFrame html={m.html} width={view === "phone" ? 375 : "full"} title="Email preview" />}
      </div>
    </div>
  );
}
