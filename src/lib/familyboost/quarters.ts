// FamilyBoost quarters (Inland Revenue): 1 Jul–30 Sep, 1 Oct–31 Dec,
// 1 Jan–31 Mar, 1 Apr–30 Jun. Pure date helpers (YYYY-MM-DD strings).

export type Quarter = { key: string; start: string; end: string; label: string };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The quarter a date falls in, e.g. 2026-11-04 → 2026-Q4 (1 Oct–31 Dec 2026). */
export function quarterOf(date: string): Quarter {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const q = Math.floor((m - 1) / 3) + 1;
  const startMonth = (q - 1) * 3 + 1;
  const endMonth = startMonth + 2;
  const lastDay = new Date(Date.UTC(y, endMonth, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    key: `${y}-Q${q}`,
    start: `${y}-${pad(startMonth)}-01`,
    end: `${y}-${pad(endMonth)}-${pad(lastDay)}`,
    label: `1 ${MONTHS[startMonth - 1]} – ${lastDay} ${MONTHS[endMonth - 1]} ${y}`,
  };
}

export function quarterByKey(key: string): Quarter | null {
  const m = /^(\d{4})-Q([1-4])$/.exec(key);
  if (!m) return null;
  return quarterOf(`${m[1]}-${String((Number(m[2]) - 1) * 3 + 1).padStart(2, "0")}-01`);
}

/** Mondays of every week that has at least one weekday inside `from`…`to`. */
export function weeksTouching(from: string, to: string): string[] {
  const d = new Date(`${from}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const out: string[] = [];
  for (;;) {
    const monday = d.toISOString().slice(0, 10);
    if (monday > to) break;
    const friday = new Date(d);
    friday.setUTCDate(friday.getUTCDate() + 4);
    if (friday.toISOString().slice(0, 10) >= from) out.push(monday);
    d.setUTCDate(d.getUTCDate() + 7);
  }
  return out;
}

/** The last quarter that has finished, e.g. 2 January 2027 → 1 October – 31 December 2026. */
export function lastCompleted(today: string): Quarter {
  const d = new Date(`${quarterOf(today).start}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return quarterOf(d.toISOString().slice(0, 10));
}
