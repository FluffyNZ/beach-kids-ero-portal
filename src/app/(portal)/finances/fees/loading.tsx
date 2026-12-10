// Shown straight away when Fees is opened from the sidebar, until the
// week's fees are worked out.
export default function FeesLoading() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5" aria-busy="true">
      <span className="sr-only">Loading fees…</span>
      <div className="flex flex-col gap-2">
        <span className="h-7 w-24 animate-pulse rounded-lg bg-charcoal/[0.06]" />
        <span className="h-4 w-80 animate-pulse rounded bg-charcoal/[0.05]" />
      </div>
      <div className="h-12 animate-pulse rounded-xl border border-charcoal/10 bg-white" />
      <div className="h-24 animate-pulse rounded-2xl border border-charcoal/10 bg-white" />
      <div className="h-96 animate-pulse rounded-2xl border border-charcoal/10 bg-white" />
    </div>
  );
}
