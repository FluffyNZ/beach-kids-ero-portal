"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markFamilyNoticeSeen } from "@/lib/actions/family-accept";

// Shown once, the first time a family signs in. Privacy Act 2020 (IPP 3 and
// 3A): what the centre holds, why, who sees it, and how to see or correct it.
// The wording is for the centre to check before any family is invited.
export function FamilyNotice() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-charcoal/10 bg-white px-5 py-6 text-sm text-charcoal" data-family-notice>
      <h1 className="text-xl font-semibold">Before you start: your privacy</h1>
      <p>Beach Kids uses this app to share photos and updates about your child with you. Here&apos;s what that involves.</p>
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          <span className="font-medium">What we hold about you:</span> your name, email address and how you&apos;re related to your child, from your child&apos;s enrolment, and when you sign in and what you open in the app.
        </li>
        <li>
          <span className="font-medium">Why:</span> to make sure only your child&apos;s own whānau see what&apos;s shared about them, and to keep a record if something goes wrong.
        </li>
        <li>
          <span className="font-medium">Who sees it:</span> the centre&apos;s managers. Other families never see your details, and you never see theirs.
        </li>
        <li>
          <span className="font-medium">What you&apos;ll see:</span> only what the centre has checked and chosen to share with your family. Nothing is shared about another child without their family&apos;s permission.
        </li>
        <li>
          <span className="font-medium">Your rights:</span> you can ask the centre to see or correct the information held about you, or to stop using the app at any time.
        </li>
      </ul>
      {error && (
        <p role="alert" className="text-status-action">
          {error}
        </p>
      )}
      <button
        type="button"
        className="btn-primary self-start"
        disabled={pending}
        data-notice-ok
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await markFamilyNoticeSeen();
            if (!r.ok) return setError(r.error ?? "That didn't save.");
            router.refresh();
          })
        }
      >
        {pending ? "Saving…" : "I've read this"}
      </button>
    </section>
  );
}
