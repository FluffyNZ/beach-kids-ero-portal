"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { isIsoDate, isWeekday } from "@/lib/health-safety/dates";
import type { HsRoom } from "@/lib/data/health-safety";

/** Opens a room's record for an earlier weekday. */
export function EarlierCheckPicker({ rooms, today }: { rooms: HsRoom[]; today: string }) {
  const router = useRouter();
  const [roomId, setRoomId] = useState(rooms[0]?.id ?? "");
  const [date, setDate] = useState("");
  const [error, setError] = useState<string | null>(null);

  function open() {
    if (!roomId) return setError("Choose a room.");
    if (!isIsoDate(date)) return setError("Choose a date.");
    if (date > today) return setError("Choose today or an earlier date.");
    if (!isWeekday(date)) return setError("Checks are recorded on weekdays only.");
    setError(null);
    router.push(`/records/hazards/rooms/${roomId}/${date}`);
  }

  return (
    <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:p-5">
      <div className="flex-1">
        <label className="label" htmlFor="earlier-room">
          Room
        </label>
        <select id="earlier-room" className="input" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex-1">
        <label className="label" htmlFor="earlier-date">
          Date
        </label>
        <input id="earlier-date" type="date" max={today} className="input" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <button type="button" className="btn-secondary min-h-[44px]" onClick={open}>
        Open check
      </button>
      {error && (
        <p role="alert" className="text-sm text-status-action sm:basis-full">
          {error}
        </p>
      )}
    </div>
  );
}
