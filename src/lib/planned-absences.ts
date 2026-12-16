import type { AwayReason } from "@/lib/time-away";

export type AbsenceCharge = "charge" | "waive";
export type AbsenceCell = {
  date: string;
  hours: number;
  blocked: string | null;
  canCancel: boolean;
  existing: {
    id: string;
    charge: AbsenceCharge | null;
    reason: AwayReason;
    note: string | null;
    start: string;
    end: string;
  } | null;
};
export type AbsenceRow = {
  childId: string;
  name: string;
  roomId: string | null;
  roomName: string | null;
  roomColor: string | null;
  fixed: boolean;
  fixedWaiverAmounts: number[] | null;
  cells: AbsenceCell[];
};
export type AbsenceWeek = {
  weekStart: string;
  today: string;
  dates: { date: string; closed: string | null; reduced: string | null }[];
  rows: AbsenceRow[];
};
export type AbsenceEntry = { childId: string; date: string; charge: AbsenceCharge };
export type AbsenceResult = { ok: true; count: number } | { ok: false; error: string };
