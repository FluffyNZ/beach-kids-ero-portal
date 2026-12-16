"use client";

// Photos → Settings (stage 3): who can do what with photos, which rooms
// they work in, and the activity categories. Admin logins only.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PHOTO_PERMS } from "@/lib/photos/access";
import { saveActivity, setPhotoAccess } from "@/lib/actions/moments";
import { cn } from "@/lib/utils";

type Login = { id: string; name: string; role: string; staffName: string | null; access: Record<string, unknown> | null };
const ROLE: Record<string, string> = { admin: "Admin", manager: "Manager", kaiako: "Kaiako" };

export function PhotoAccessList({ logins, rooms }: { logins: Login[]; rooms: Array<{ id: string; name: string }> }) {
  return (
    <ul className="flex flex-col gap-3" data-access-list>
      {logins.map((l) => (
        <AccessRow key={l.id} login={l} rooms={rooms} />
      ))}
    </ul>
  );
}

function AccessRow({ login, rooms }: { login: Login; rooms: Array<{ id: string; name: string }> }) {
  const router = useRouter();
  const admin = login.role === "admin";
  const initial = Object.fromEntries(PHOTO_PERMS.map((p) => [p.column, Boolean(login.access?.[p.column])])) as Record<string, boolean>;
  const [perms, setPerms] = useState(initial);
  const [roomIds, setRoomIds] = useState<string[]>(Array.isArray(login.access?.room_ids) ? (login.access!.room_ids as string[]) : []);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const on = PHOTO_PERMS.filter((p) => perms[p.column]);
  const summary = admin ? "Everything (admin)" : on.length === 0 ? "No photo access" : perms.can_manage ? "Manages all photos" : on.map((p) => p.label.replace(" photos", "").replace(" moments", "")).join(", ");
  const save = () =>
    start(async () => {
      setMsg(null);
      const r = await setPhotoAccess(login.id, perms, roomIds);
      setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  return (
    <li className="rounded-2xl border border-charcoal/10 bg-white" data-access-login={login.name}>
      <button type="button" className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left" onClick={() => !admin && setOpen((v) => !v)} aria-expanded={admin ? undefined : open} disabled={admin}>
        <span className="min-w-0">
          <span className="block font-semibold text-charcoal">{login.name}</span>
          <span className="block text-xs text-charcoal/60">
            {ROLE[login.role] ?? login.role}
            {login.staffName ? ` · ${login.staffName}` : " · not linked to a staff record"}
            {" · "}
            <span data-access-summary>{summary}</span>
            {!admin && on.length > 0 && !perms.can_manage ? ` · ${roomIds.length ? roomIds.map((id) => rooms.find((r) => r.id === id)?.name ?? "a room").join(", ") : "every room"}` : ""}
          </span>
        </span>
        {!admin && <span className="shrink-0 text-sm font-medium text-lilac-700">{open ? "Close" : "Change"}</span>}
      </button>
      {open && (
        <div className="flex flex-col gap-4 border-t border-charcoal/10 px-4 py-4">
          <fieldset>
            <legend className="label">What they can do</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {PHOTO_PERMS.map((p) => (
                <label key={p.key} className="flex cursor-pointer items-start gap-2 rounded-xl border border-charcoal/10 px-3 py-2">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-charcoal" checked={perms[p.column]} onChange={(e) => setPerms((x) => ({ ...x, [p.column]: e.target.checked }))} data-perm={p.key} />
                  <span>
                    <span className="block text-sm font-medium text-charcoal">{p.label}</span>
                    <span className="block text-xs text-charcoal/60">{p.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="label">Rooms (none ticked = every room)</legend>
            <div className="flex flex-wrap gap-1.5">
              {rooms.map((r) => (
                <label key={r.id} className={cn("cursor-pointer rounded-full border px-3 py-1.5 text-sm", roomIds.includes(r.id) ? "border-charcoal bg-charcoal text-white" : "border-charcoal/20 text-charcoal")}>
                  <input type="checkbox" className="sr-only" checked={roomIds.includes(r.id)} onChange={() => setRoomIds((x) => (x.includes(r.id) ? x.filter((y) => y !== r.id) : [...x, r.id]))} data-perm-room={r.name} />
                  {r.name}
                </label>
              ))}
            </div>
          </fieldset>
          <p className="text-xs text-charcoal/60">Uploading, tagging, editing, publishing, downloading or deleting also switches on viewing. Only admin logins can change this.</p>
          {msg && <p role={msg.ok ? "status" : "alert"} className={cn("rounded-lg px-3 py-2 text-sm", msg.ok ? "bg-status-readyBg" : "bg-status-actionBg text-status-action")}>{msg.text}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => { setPerms(Object.fromEntries(PHOTO_PERMS.map((p) => [p.column, false])) as Record<string, boolean>); setRoomIds([]); }}>
              Switch all off
            </button>
            <button type="button" className="btn-primary" disabled={pending} onClick={save} data-save-access>
              {pending ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

type Activity = { id: string; name: string; active: boolean; sortOrder: number; used: number };

export function ActivityList({ activities }: { activities: Activity[] }) {
  const router = useRouter();
  const [rows, setRows] = useState(activities);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const save = (a: { id: string | null; name: string; active: boolean; sortOrder: number }, done?: () => void) =>
    start(async () => {
      setMsg(null);
      const r = await saveActivity(a);
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      setMsg({ ok: true, text: "Saved." });
      done?.();
      router.refresh();
    });
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const a = rows[i], b = rows[j];
    const next = rows.slice();
    next[i] = { ...b, sortOrder: a.sortOrder };
    next[j] = { ...a, sortOrder: b.sortOrder };
    setRows(next);
    save({ id: a.id, name: a.name, active: a.active, sortOrder: b.sortOrder });
    save({ id: b.id, name: b.name, active: b.active, sortOrder: a.sortOrder });
  };
  return (
    <div className="flex flex-col gap-3" data-activity-list>
      <ul className="divide-y divide-charcoal/5 rounded-2xl border border-charcoal/10 bg-white">
        {rows.map((a, i) => (
          <li key={a.id} className="flex flex-wrap items-center gap-2 px-4 py-2" data-activity-row={a.name}>
            <input className="input min-w-0 flex-1" defaultValue={a.name} aria-label={`Name for ${a.name}`} onBlur={(e) => e.target.value.trim() !== a.name && save({ id: a.id, name: e.target.value, active: a.active, sortOrder: a.sortOrder })} data-activity-name />
            <label className="flex items-center gap-1.5 text-sm text-charcoal/80">
              <input type="checkbox" className="h-4 w-4 accent-charcoal" checked={a.active} onChange={(e) => { const v = e.target.checked; setRows((x) => x.map((y) => (y.id === a.id ? { ...y, active: v } : y))); save({ id: a.id, name: a.name, active: v, sortOrder: a.sortOrder }); }} data-activity-active />
              Offered
            </label>
            <span className="w-20 text-xs text-charcoal/50">{a.used ? `${a.used} moment${a.used === 1 ? "" : "s"}` : ""}</span>
            <button type="button" className="btn-ghost px-2 py-1 text-sm" disabled={i === 0 || pending} onClick={() => move(i, -1)} aria-label={`Move ${a.name} up`}>
              ↑
            </button>
            <button type="button" className="btn-ghost px-2 py-1 text-sm" disabled={i === rows.length - 1 || pending} onClick={() => move(i, 1)} aria-label={`Move ${a.name} down`}>
              ↓
            </button>
          </li>
        ))}
      </ul>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); save({ id: null, name, active: true, sortOrder: (rows[rows.length - 1]?.sortOrder ?? 0) + 10 }, () => setName("")); }}>
        <input className="input flex-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="New activity, e.g. Gardening" aria-label="New activity" data-new-activity />
        <button type="submit" className="btn-secondary" disabled={!name.trim() || pending} data-add-activity>
          Add
        </button>
      </form>
      <p className="text-xs text-charcoal/60">Untick &ldquo;Offered&rdquo; to stop offering one; moments that already use it keep it.</p>
      {msg && <p role={msg.ok ? "status" : "alert"} className={cn("rounded-lg px-3 py-2 text-sm", msg.ok ? "bg-status-readyBg" : "bg-status-actionBg text-status-action")}>{msg.text}</p>}
    </div>
  );
}
