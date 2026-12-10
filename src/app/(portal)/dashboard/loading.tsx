// Shown straight away when Home is opened from the sidebar, until Today and
// Rooms today arrive (the rest of Home then streams in on its own).
export default function HomeLoading() {
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6" aria-busy="true">
      <span className="sr-only">Loading Home…</span>
      <div className="flex flex-col gap-2">
        <span className="h-7 w-64 animate-pulse rounded-lg bg-charcoal/[0.06]" />
        <span className="h-4 w-40 animate-pulse rounded bg-charcoal/[0.05]" />
      </div>
      <div className="h-36 animate-pulse rounded-2xl border border-charcoal/10 bg-white" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="h-72 animate-pulse rounded-2xl border border-charcoal/10 bg-white lg:col-span-2" />
        <div className="h-72 animate-pulse rounded-2xl border border-charcoal/10 bg-white" />
      </div>
    </div>
  );
}
