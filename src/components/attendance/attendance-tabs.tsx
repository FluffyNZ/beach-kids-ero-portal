import Link from "next/link";

export function AttendanceTabs({ week, room, planned = false }: { week: string; room: string; planned?: boolean }) {
  const params = new URLSearchParams({ week });
  if (room) params.set("room", room);
  return (
    <nav aria-label="Attendance" className="flex gap-4 border-b border-charcoal/10 text-sm">
      {[{ label: "Weekly hours", route: "", active: !planned },
        { label: "Planned absences", route: "/absences", active: planned }].map(({ label, route, active }) => (
        <Link key={label} href={"/children/hours" + route + "?" + params}
          className={"border-b-2 py-2.5 font-medium " + (active ? "border-lilac-600 text-lilac-700" : "border-transparent text-charcoal/70 hover:text-charcoal")}
          aria-current={active ? "page" : undefined}>{label}</Link>
      ))}
    </nav>
  );
}
