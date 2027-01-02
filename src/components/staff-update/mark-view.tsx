import type { Mark } from "@/lib/staff-update/types";

/** A signature as it was made. Drawn from numbers or plain text only. */
export function MarkView({ mark, name, className = "h-14" }: { mark: Mark; name: string; className?: string }) {
  if (mark.kind === "typed") return <span className="block break-words py-1 text-2xl italic text-[#2A2338]" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }} data-mark="typed">{mark.name}</span>;
  return <svg viewBox="0 0 600 200" role="img" aria-label={`Signature of ${name}`} className={className} preserveAspectRatio="xMinYMid meet" data-mark="drawn">{mark.lines.map((l, i) => <polyline key={i} points={l.join(" ")} fill="none" stroke="#2A2338" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />)}</svg>;
}
