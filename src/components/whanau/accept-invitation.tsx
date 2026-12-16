"use client";

import { useState, useTransition } from "react";
import { acceptInvitation } from "@/lib/actions/family-accept";

export function AcceptInvitation({ token }: { token: string }) {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ next: string; message: string } | null>(null);
  const [pending, start] = useTransition();
  if (done) {
    return (
      <div className="flex flex-col gap-3" data-accepted>
        <p role="status" className="text-sm">
          {done.message}
        </p>
        <a href={done.next} className="btn-primary self-start" data-accept-next>
          Continue
        </a>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {error && (
        <p role="alert" className="text-sm text-status-action">
          {error}
        </p>
      )}
      <button
        type="button"
        className="btn-primary self-start"
        disabled={pending}
        data-accept
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await acceptInvitation(token);
            if (!r.ok) return setError(r.error);
            setDone({ next: r.next, message: r.message });
          })
        }
      >
        {pending ? "Setting up…" : "Accept the invitation"}
      </button>
    </div>
  );
}
