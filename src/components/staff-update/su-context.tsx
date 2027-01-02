"use client";

import { createContext, useContext, useMemo } from "react";
import { answerMyThread, markMyThreadSeen, replyToUpdate, sendMyFeedback, signReview } from "@/lib/actions/staff-update";
import { linkAnswer, linkSay, linkSeen, linkSend, linkSign } from "@/lib/actions/staff-link";
import type { Mark } from "@/lib/staff-update/types";

type Fb = { kind: string; body: string; key: string };
type Res = { ok: true } | { ok: false; error: string };
type Su = { link: boolean; home: string; review: (id: string) => string; read: (id: string, compare?: boolean) => string; file: (id: string, which: string) => string; sign: (id: string, versionId: string, ok: boolean, mark: Mark | null, f: Fb | null) => Promise<Res>; send: (id: string, f: Fb) => Promise<Res>; say: (editionId: string, body: string, key: string) => Promise<Res>; answer: (threadId: string, body: string) => Promise<Res>; seen: (threadId: string) => Promise<Res> };

const MY: Su = { link: false, home: "/my", review: (id) => `/my/reviews/${id}`, read: (id, c) => `/my/reviews/${id}/read${c ? "?copy=compare" : ""}`, file: (id, w) => `/my/reviews/${id}/file/${w}`, sign: signReview, send: sendMyFeedback, say: replyToUpdate, answer: answerMyThread, seen: markMyThreadSeen };
const Ctx = createContext<Su>(MY);
export const useSu = () => useContext(Ctx);

/** The same screens, working from someone's private email link instead of a login. */
export function LinkProvider({ token, children }: { token: string; children: React.ReactNode }) {
  const v = useMemo<Su>(() => { const h = `/update/${token}`; return { link: true, home: h, review: (id) => `${h}/review/${id}`, read: (id, c) => `${h}/read/${id}${c ? "?copy=compare" : ""}`, file: (id, w) => `${h}/file/${id}/${w}`, sign: (id, ver, ok, mark, f) => linkSign(token, id, ver, ok, mark, f), send: (id, f) => linkSend(token, id, f), say: (_e, body, key) => linkSay(token, body, key), answer: (_t, body) => linkAnswer(token, body), seen: () => linkSeen(token) }; }, [token]);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
