"use client";

import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { ieDate, sourceLabel } from "@/lib/evaluation/constants";
import type { IeRoom } from "@/lib/evaluation/types";

export type RoomItem = { id: string; roomId: string | null; excerpt: string; source: string; author: string | null; date: string; href: string };

/** Recent examples the viewer may read. The room filter is remembered on this
 * device for this login. */
export function FromTheRooms({ items, rooms, viewerId }: { items: RoomItem[]; rooms: IeRoom[]; viewerId: string }) {
  const storeKey = `ie-room:${viewerId}`;
  const [room, setRoom] = React.useState("");
  React.useEffect(() => {
    try {
      const v = localStorage.getItem(storeKey);
      if (v && (v === "" || rooms.some((r) => r.id === v))) setRoom(v);
    } catch {}
  }, [storeKey, rooms]);
  const choose = (v: string) => {
    setRoom(v);
    try {
      localStorage.setItem(storeKey, v);
    } catch {}
  };
  const shown = items.filter((i) => !room || i.roomId === room).slice(0, 6);
  const roomName = (id: string | null) => rooms.find((r) => r.id === id)?.name ?? "No room";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="ie-rooms-title" className="text-lg font-semibold text-charcoal">From the rooms</h2>
        <label className="flex items-center gap-2 text-sm">
          <span className="sr-only">Room</span>
          <select className="input min-h-[40px] py-1.5" value={room} onChange={(e) => choose(e.target.value)} data-ie-room-filter>
            <option value="">All rooms</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </label>
      </div>
      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-charcoal/15 px-4 py-5 text-sm text-charcoal/70">{items.length ? "Nothing from this room yet." : "No examples shared yet."}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-charcoal/10 rounded-[1.25rem] border border-charcoal/10 bg-white" data-ie-recent>
          {shown.map((i) => (
            <li key={i.id} className="flex flex-col gap-1 px-4 py-3" data-ie-recent-item>
              <p className="flex flex-wrap gap-x-2 text-xs text-charcoal/70">
                <span className="font-semibold text-charcoal">{roomName(i.roomId)}</span>
                <span>· {sourceLabel(i.source)}</span>
                {i.author && <span>· {i.author}</span>}
                <span>· {ieDate(i.date)}</span>
              </p>
              <p className={cn("text-sm text-charcoal", "line-clamp-2")}>{i.excerpt}</p>
              <Link href={i.href} className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">Details</Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
