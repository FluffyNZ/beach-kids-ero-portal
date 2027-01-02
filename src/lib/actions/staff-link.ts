"use server";
// What someone can do from the private link in their own email, with nobody
// signed in. Each is one call to su_by_link (0167), which checks the link and
// then the person, the review, the version and the dates.
import { byLink, canOpenFile, CANT_OPEN, type LinkRead } from "@/lib/staff-update/link";
import type { Mark } from "@/lib/staff-update/types";

type Done<T = {}> = ({ ok: true } & T) | { ok: false; error: string };
const PLAIN = new Set(["22023", "42501", "40001", "P0002"]);
const ENDED = "This link has ended. Ask for a new one. What you wrote is still on this page, so copy it first.";

function done<T>(r: LinkRead<T> & { error?: { code?: string; message?: string } }, what: string): Done<{ data: T }> {
  if (r.kind === "ok") return { ok: true, data: r.data };
  if (r.kind === "end") return { ok: false, error: ENDED };
  return { ok: false, error: r.error?.message && PLAIN.has(r.error.code ?? "") ? r.error.message : what };
}

export async function linkSign(token: string, id: string, versionId: string, confirmed: boolean, mark: Mark | null, feedback: { kind: string; body: string; key: string } | null): Promise<Done<{ no: number }>> {
  const f = await byLink<{ file: { path: string } | null }>(token, "file", { id, which: "assigned" });
  if (f.kind === "ok" && f.data.file && !(await canOpenFile(f.data.file.path))) return { ok: false, error: CANT_OPEN };
  const r = done(await byLink<{ no: number }>(token, "sign", { id, versionId, confirmed, mark, feedback }), "We couldn't tell whether that saved. Try again: you can't sign twice.");
  return r.ok ? { ok: true, no: r.data.no } : r;
}
const small = async (token: string, what: string, p: Record<string, unknown>): Promise<Done> => {
  const r = done(await byLink(token, what, p), "It didn't send. What you wrote is still here. Try again.");
  return r.ok ? { ok: true } : r;
};
export const linkSend = async (token: string, id: string, feedback: { kind: string; body: string; key: string }) => small(token, "send", { id, feedback });
export const linkSay = async (token: string, body: string, key: string) => small(token, "say", { body, key });
export const linkAnswer = async (token: string, body: string) => small(token, "answer", { body });
export const linkSeen = async (token: string) => small(token, "seen", {});
