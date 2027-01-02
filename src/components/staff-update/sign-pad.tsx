"use client";

import { useRef, useState } from "react";
import type { Mark } from "@/lib/staff-update/types";
import { suField, suLabel, suLink } from "./parts";
import { cn } from "@/lib/utils";

const W = 600, H = 200, MOST = 3200;
const clamp = (v: number, m: number) => Math.max(0, Math.min(m, Math.round(v)));

/** Sign with a finger, pen or mouse, or type a name. Either way it's kept as lines or words, never a picture. */
export function SignPad({ value, onChange }: { value: Mark | null; onChange: (m: Mark | null) => void }) {
  const [typing, setTyping] = useState(false), [lines, setLines] = useState<number[][]>([]), now = useRef<number[] | null>(null), box = useRef<SVGSVGElement>(null), count = useRef(0);
  const at = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); return [clamp(((e.clientX - r.left) / r.width) * W, W), clamp(((e.clientY - r.top) / r.height) * H, H)]; };
  const down = (e: React.PointerEvent) => { if (e.button > 0 || now.current || count.current > MOST) return; e.preventDefault(); box.current!.setPointerCapture(e.pointerId); now.current = at(e); setLines((l) => [...l, [...now.current!]]); };
  const move = (e: React.PointerEvent) => {
    const l = now.current;
    if (!l || count.current > MOST) return;
    const [x, y] = at(e), dx = x - l[l.length - 2], dy = y - l[l.length - 1];
    if (dx * dx + dy * dy < 9) return;
    l.push(x, y); count.current++;
    const copy = [...l];
    setLines((all) => [...all.slice(0, -1), copy]);
  };
  const up = () => { const l = now.current; if (!l) return; if (l.length === 2) l.push(Math.min(W, l[0] + 1), l[1]); const copy = [...l]; now.current = null; setLines((all) => { const next = [...all.slice(0, -1), copy]; queueMicrotask(() => onChange({ kind: "drawn", lines: next })); return next; }); };
  const clear = () => { now.current = null; count.current = 0; setLines([]); onChange(null); };
  return (
    <div className="flex flex-col gap-2" data-sign-pad={typing ? "type" : "draw"}>
      {typing ? (
        <label className="block"><span className={suLabel}>Type your full name to sign</span><input className={cn(suField, "min-h-[56px] text-xl italic sm:text-xl")} style={{ fontFamily: "Georgia, 'Times New Roman', serif" }} maxLength={120} autoComplete="off" value={value?.kind === "typed" ? value.name : ""} onChange={(e) => onChange(e.target.value ? { kind: "typed", name: e.target.value } : null)} data-sign-typed /></label>
      ) : (
        <div>
          <p id="sign-label" className={suLabel}>Sign here</p>
          <div className="relative overflow-hidden rounded-xl border border-charcoal/25 bg-white">
            <svg ref={box} viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby="sign-label" className="block w-full cursor-crosshair touch-none select-none" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} data-sign-draw>
              <line x1={30} x2={W - 30} y1={158} y2={158} stroke="#C9C3D6" strokeWidth={1.5} />
              {lines.map((l, i) => <polyline key={i} points={l.join(" ")} fill="none" stroke="#2A2338" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />)}
            </svg>
            {!lines.length && <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-[38%] text-center text-[15px] text-charcoal/60">Use your finger, a pen or a mouse</span>}
          </div>
        </div>
      )}
      <div className="flex flex-wrap justify-between gap-x-4">
        <button type="button" className={cn(suLink, "min-h-[44px] text-[15px]")} onClick={() => { clear(); setTyping(!typing); }} data-sign-switch>{typing ? "Draw it instead" : "Type my name instead"}</button>
        {!typing && lines.length > 0 && <button type="button" className={cn(suLink, "min-h-[44px] text-[15px]")} onClick={clear} data-sign-clear>Clear</button>}
      </div>
    </div>
  );
}
