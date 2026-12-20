"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { StaffAvatar } from "@/components/staff/staff-avatar";
import { StaffActionsMenu } from "@/components/staff/staff-actions-menu";
import { StatusPill } from "@/components/ui/status-pill";
import { useRecordEdit } from "@/components/ui/record-shell";
import { ArrowLeftIcon, MailIcon, PersonIcon, PhoneIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { useProfileTarget } from "./profile-nav";

export type HeaderEmergency = { name: string | null; relationship: string | null; phone: string | null };

/** tel: links want digits and a leading +, nothing else. */
function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

/** The emergency contact, shown only when someone taps the button. */
function EmergencyButton({ emergency, firstName, compact }: { emergency: HeaderEmergency; firstName: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const go = useProfileTarget();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  const has = Boolean(emergency.name || emergency.phone);
  return (
    <div className={cn("relative", compact && "flex-1")} ref={ref}>
      <button
        type="button"
        className={cn("btn-secondary min-h-[44px] w-full justify-center", compact && "px-3")}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        data-emergency-button
      >
        <PersonIcon className="h-4 w-4" />
        Emergency contact
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            role="dialog"
            aria-label={`${firstName}'s emergency contact`}
            className="absolute right-0 z-40 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-charcoal/10 bg-white p-4 shadow-cardHover"
            data-emergency-card
          >
            <p className="text-xs font-semibold uppercase tracking-wide text-charcoal/60">Emergency contact</p>
            {has ? (
              <>
                <p className="mt-1.5 text-base font-semibold text-charcoal">{emergency.name ?? "Name not recorded"}</p>
                {emergency.relationship && <p className="text-sm text-charcoal/70">{emergency.relationship}</p>}
                {emergency.phone ? (
                  <a href={telHref(emergency.phone)} className="btn-primary mt-3 w-full justify-center" data-emergency-call>
                    <PhoneIcon className="h-4 w-4" />
                    Call {emergency.name?.split(/\s+/)[0] ?? ""} · {emergency.phone}
                  </a>
                ) : (
                  <p className="mt-2 text-sm text-charcoal/70">No phone number recorded.</p>
                )}
              </>
            ) : (
              <p className="mt-1.5 text-sm text-charcoal/80">No emergency contact recorded for {firstName}.</p>
            )}
            <button
              type="button"
              className="mt-3 text-sm font-semibold text-lilac-700 underline-offset-4 hover:underline"
              onClick={() => {
                setOpen(false);
                go({ kind: "tab", tab: "employment", anchor: "panel-emergency", open: "emergency" });
              }}
            >
              {has ? "Edit emergency contact" : "Add an emergency contact"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** The profile header: photo, name, status, role · room · employment type,
 * and the everyday actions: Call, Email, Emergency contact, Edit profile. */
export function ProfileHeader({
  staffId,
  fullName,
  photoUrl,
  status,
  subtitle,
  mobile,
  emergency,
}: {
  staffId: string;
  fullName: string;
  photoUrl: string | null;
  status: "active" | "former";
  /** Role, room and employment type, in that order; empty parts left out. */
  subtitle: string[];
  mobile: string | null;
  emergency: HeaderEmergency;
}) {
  const { openEdit } = useRecordEdit();
  const firstName = fullName.trim().split(/\s+/)[0];
  const statusPill = (
    <StatusPill tone={status === "active" ? "ready" : "neutral"} className="shrink-0">
      {status === "active" ? "Active" : "Former staff"}
    </StatusPill>
  );
  const call = (full: boolean) => mobile ? (
    <a href={telHref(mobile)} className={cn("btn-secondary min-h-[44px] justify-center", full && "w-full")} data-call-button>
      <PhoneIcon className="h-4 w-4" />
      Call
    </a>
  ) : (
    <button type="button" className={cn("btn-secondary min-h-[44px] justify-center opacity-60", full && "w-full")} disabled title="No mobile number recorded" data-call-button>
      <PhoneIcon className="h-4 w-4" />
      Call
    </button>
  );

  return (
    <header className="flex flex-col gap-5" data-profile-header>
      <div className="flex items-center justify-between">
        <Link href="/staff" className="inline-flex min-h-[44px] items-center gap-1.5 rounded text-sm font-semibold text-lilac-700 hover:underline sm:min-h-0">
          <ArrowLeftIcon className="h-4 w-4" />
          Staff
        </Link>
        <div className="flex items-center gap-1 sm:hidden">
          <button type="button" onClick={openEdit} className="min-h-[44px] rounded px-2 text-sm font-semibold text-lilac-700" aria-haspopup="dialog">
            Edit profile
          </button>
          <StaffActionsMenu staffId={staffId} fullName={fullName} status={status} />
        </div>
      </div>

      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-4 sm:gap-5">
          <span className="sm:hidden">
            <StaffAvatar fullName={fullName} photoUrl={photoUrl} size="lg" decorative />
          </span>
          <span className="hidden sm:block">
            <StaffAvatar fullName={fullName} photoUrl={photoUrl} size="xl" decorative />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="break-words text-2xl font-semibold tracking-tight text-charcoal sm:text-[2rem] sm:leading-tight">{fullName}</h1>
              <span className="hidden sm:inline-flex">{statusPill}</span>
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-charcoal/70 sm:text-base" data-profile-subtitle>
              {subtitle.map((s, i) => (
                <span key={i} className="flex items-center gap-2">
                  {i > 0 && <span aria-hidden="true">·</span>}
                  {s}
                </span>
              ))}
              {status !== "active" && <span className="sm:hidden">{statusPill}</span>}
            </p>
          </div>
        </div>

        {/* Computer: all four actions and More. */}
        <div className="hidden shrink-0 flex-wrap items-center gap-2 sm:flex">
          {call(false)}
          <Link href={`/email/compose?staffId=${staffId}`} className="btn-secondary min-h-[44px]" data-email-button>
            <MailIcon className="h-4 w-4" />
            Email
          </Link>
          <EmergencyButton emergency={emergency} firstName={firstName} />
          <button type="button" onClick={openEdit} className="btn-primary min-h-[44px]" aria-haspopup="dialog" data-edit-profile>
            Edit profile
          </button>
          <StaffActionsMenu staffId={staffId} fullName={fullName} status={status} />
        </div>

        {/* Phone: the two most useful actions, full width. */}
        <div className="flex gap-2 sm:hidden">
          <span className="w-[38%]">{call(true)}</span>
          <EmergencyButton emergency={emergency} firstName={firstName} compact />
        </div>
      </div>
    </header>
  );
}
