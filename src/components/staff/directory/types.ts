import type { Tone } from "@/lib/staff-format";

/** One staff member as the Staff directory shows them. Built on the server from
 * the staff list and the directory's summary facts; no documents are sent. */
export type DirectoryStaff = {
  id: string;
  fullName: string;
  role: string | null;
  photoUrl: string | null;
  roomId: string | null;
  roomName: string | null;
  roomColor: string | null;
  contractType: string | null;
  contractLabel: string | null;
  isRelief: boolean;
  status: "active" | "former";
  /** Only set where a qualification is relevant to the role. */
  qualification: { label: string; tone: Tone } | null;
  /** Required documents (existing rules) not on file, by name. */
  missingRequired: string[];
  /** Documents (newest version of each) and a practising certificate that are expired or due within 90 days, soonest first. */
  renewals: { label: string; date: string; days: number }[];
  /** The qualification review, when overdue or due within 90 days. */
  review: { date: string; days: number } | null;
  /** Optional details not recorded (never counted as needing attention). */
  optionalMissing: string[];
};

export type DirectoryRoom = { id: string; name: string; color: string | null };

/** A Staff tools link this login may use (worked out on the server). */
export type StaffTool = { key: "safety" | "registrations" | "pay-parity" | "import"; label: string; href: string };

export type View = "active" | "needs" | "former";
export type Reason = "" | "missing" | "documents" | "reviews";
export type SortKey = "name" | "room" | "type" | "qual";

export const needsAttention = (s: DirectoryStaff) => s.status === "active" && (s.missingRequired.length > 0 || s.renewals.length > 0 || s.review !== null);
export const hasReason = (s: DirectoryStaff, r: Reason) =>
  r === "missing" ? s.missingRequired.length > 0 : r === "documents" ? s.renewals.length > 0 : r === "reviews" ? s.review !== null : true;
