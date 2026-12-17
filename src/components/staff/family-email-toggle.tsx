"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setStaffInFamilyEmails } from "@/lib/actions/onboarding";

/** Whether this staff member (and their profile photo) appears in "Meet your teachers" in family welcome emails. Off until ticked. */
export function FamilyEmailToggle({ staffId, firstName, on, hasRoom, hasPhoto }: { staffId: string; firstName: string; on: boolean; hasRoom: boolean; hasPhoto: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(on);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="rounded-2xl border border-charcoal/10 bg-white px-5 py-4" data-family-email-toggle>
      <h2 className="text-sm font-semibold text-charcoal">Family welcome emails</h2>
      <label className="mt-2 flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-lilac-600" checked={value} disabled={pending}
          onChange={(e) => {
            const next = e.target.checked;
            setValue(next);
            start(async () => { const r = await setStaffInFamilyEmails({ staffId, show: next }); if (!r.ok) { setValue(!next); setError(r.error); } else { setError(null); router.refresh(); } });
          }}
          data-family-email-on />
        <span>Show {firstName} in &quot;Meet your teachers&quot;{hasPhoto ? ", with their profile photo" : ""}
          <span className="block text-xs text-charcoal/70">{hasRoom ? "Shown to families of children starting in their room." : "They need a room on their Employment details to be shown."} Tick only with their agreement.</span>
        </span>
      </label>
      {error && <p role="alert" className="mt-2 text-sm text-charcoal">{error}</p>}
    </section>
  );
}
