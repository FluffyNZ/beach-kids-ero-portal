import { cn } from "@/lib/utils";
import { POST_STATE_LABEL, type PostState } from "@/lib/marketing/post-state";

const STYLE: Record<PostState, { bg: string; dot: string }> = {
  draft: { bg: "bg-charcoal/[0.06]", dot: "bg-charcoal/40" },
  planned: { bg: "bg-charcoal/[0.06]", dot: "border border-charcoal/50 bg-white" },
  scheduled: { bg: "bg-lilac-100", dot: "bg-lilac-600" },
  publishing: { bg: "bg-lilac-100", dot: "bg-lilac-600 animate-pulse motion-reduce:animate-none" },
  published: { bg: "bg-status-readyBg", dot: "bg-status-ready" },
  attention: { bg: "bg-status-actionBg", dot: "bg-status-action" },
};

/** A post's state, in words, with a small coloured dot. Planned drafts use
 * a hollow dot so they never read as scheduled. */
export function PostStatePill({ state, className }: { state: PostState; className?: string }) {
  const s = STYLE[state];
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium text-charcoal", s.bg, className)}>
      <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", s.dot)} />
      {POST_STATE_LABEL[state]}
    </span>
  );
}
