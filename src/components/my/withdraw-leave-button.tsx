"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelMyLeave } from "@/lib/actions/my-leave";

/** Withdraw a request that hasn't been decided yet (asks once to confirm). */
export function WithdrawLeaveButton({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!confirming) {
    return (
      <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setConfirming(true)} aria-label={`Withdraw request for ${label}`}>
        Withdraw
      </button>
    );
  }
  return (
    <span className="flex flex-col items-start gap-2">
      <span className="text-sm text-charcoal">Withdraw this request?</span>
      <span className="flex gap-2">
        <button
          type="button"
          className="btn-danger min-h-[44px]"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await cancelMyLeave(id);
              if (!result.success) {
                setError(result.error);
                return;
              }
              setConfirming(false);
              router.refresh();
            })
          }
        >
          {pending ? "Withdrawing…" : "Yes, withdraw"}
        </button>
        <button type="button" className="btn-secondary min-h-[44px]" disabled={pending} onClick={() => setConfirming(false)}>
          Keep it
        </button>
      </span>
      {error && (
        <span role="alert" className="text-sm text-charcoal">
          {error}
        </span>
      )}
    </span>
  );
}
