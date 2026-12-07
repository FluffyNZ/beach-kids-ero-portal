"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { disconnectMetaConnection, verifyMetaConnections } from "@/lib/actions/marketing";
import type { MarketingConnectionPlatform } from "@/lib/types";

/** Asks Meta whether the stored logins are still valid. Posts nothing. */
export function VerifyConnectionsButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="flex flex-col gap-1">
      <button
        type="button"
        className="btn-secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          const res = await verifyMetaConnections();
          setBusy(false);
          setMsg(res.ok ? (res.checked === 0 ? "Nothing to check yet." : "Checked with Meta.") : res.error);
          router.refresh();
        }}
      >
        {busy ? "Checking…" : "Check connection"}
      </button>
      {msg && (
        <span role="status" className="text-sm text-charcoal/80">
          {msg}
        </span>
      )}
    </span>
  );
}

export function DisconnectButton({ platform, name }: { platform: MarketingConnectionPlatform; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button type="button" className="btn-ghost px-3 py-1.5" onClick={() => setOpen(true)}>
        Disconnect
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Disconnect ${name}?`}>
        <p className="text-sm text-charcoal/80">Scheduled posts for this account will fail until it&apos;s connected again. Nothing already posted is affected.</p>
        {error && <p className="mt-3 text-sm text-charcoal">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
            Keep connected
          </button>
          <button
            type="button"
            className="btn-danger"
            onClick={async () => {
              const res = await disconnectMetaConnection(platform);
              if (!res.ok) {
                setError(res.error);
                return;
              }
              setOpen(false);
              router.refresh();
            }}
          >
            Disconnect
          </button>
        </div>
      </Modal>
    </>
  );
}
