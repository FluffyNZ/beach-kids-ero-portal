import Link from "next/link";

/** What the booking pages show instead, when they can't be used. */
export function FirstAidUnavailable({ state }: { state: "needs_update" | "hidden" | "missing" }) {
  const text =
    state === "needs_update"
      ? "First aid bookings need the latest database update (0152)."
      : state === "missing"
        ? "This booking couldn’t be found."
        : "First aid bookings are for manager and admin logins.";
  return (
    <div className="mx-auto max-w-xl rounded-[20px] border border-charcoal/10 bg-white px-6 py-8 text-center text-sm text-charcoal" data-first-aid-unavailable={state}>
      <p>{text}</p>
      <Link href="/staff" className="mt-3 inline-block font-medium text-lilac-700 hover:underline">Back to Staff</Link>
    </div>
  );
}
