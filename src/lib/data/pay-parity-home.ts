import "server-only";
// Pay parity on Home (stage 4): admin logins only. Read once per request
// and shared by Coming up and Needs you. Never sends anything.

import * as React from "react";
import { getPayParityView, type PayParityView } from "@/lib/data/pay-parity";
import { getPayParityEmailLinks, progressInputFor } from "@/lib/data/pay-parity-email";
import { payParityEmailChoices, payParityHome, type PpComingUpItem, type PpConfirmation, type PpEmailChoice } from "@/lib/pay-parity/home";

const perRequest: <F extends (...args: any[]) => any>(fn: F) => F = (React as any).cache ?? ((fn: any) => fn);

export type PayParityHome = { ready: boolean; view: PayParityView | null; comingUp: PpComingUpItem[]; confirmations: PpConfirmation[]; choices: PpEmailChoice[] };

export const getPayParityHome = perRequest(async function getPayParityHome(): Promise<PayParityHome> {
  const view = await getPayParityView();
  if (!view.ready) return { ready: false, view, comingUp: [], confirmations: [], choices: [] };
  const { links } = await getPayParityEmailLinks();
  const input = {
    teachers: view.teachers.map((t) => ({ ...progressInputFor(t, view), staffId: t.staffId, stepChanges: t.stepChanges.map((c) => ({ id: c.id, fromStep: c.fromStep, toStep: c.toStep, effectiveFrom: c.effectiveFrom, recordedAt: c.recordedAt })) })),
    links: links.map((l) => ({ staffId: l.staffId, kind: l.kind, toStep: l.toStep, emailId: l.emailId, status: l.status, scheduledFor: l.scheduledFor, sentAt: l.sentAt })),
    today: view.today,
  };
  return { ready: true, view, ...payParityHome(input), choices: payParityEmailChoices(input) };
});
