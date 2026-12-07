"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { selectMetaPage } from "@/lib/actions/marketing";

/** After signing in with Meta: pick the Beach Kids Facebook Page. Its
 * linked Instagram professional account connects with it. */
export function ChoosePageForm({ state, pages }: { state: string; pages: { id: string; name: string; instagramAccountName: string | null }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-lilac-200 bg-lilac-50 p-5">
      <div>
        <p className="text-base font-semibold text-charcoal">Which Facebook Page is Beach Kids?</p>
        <p className="mt-1 text-sm text-charcoal/80">
          Meta returned {pages.length} {pages.length === 1 ? "Page" : "Pages"}. Choose the Beach Kids Page — its linked Instagram account connects with it.
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        {pages.map((page) => (
          <li key={page.id}>
            <button
              type="button"
              disabled={busy !== null}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-charcoal/15 bg-white px-4 py-3 text-left hover:border-lilac-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal disabled:opacity-60"
              onClick={async () => {
                setBusy(page.id);
                setError(null);
                const res = await selectMetaPage(state, page.id);
                if (!res.ok) {
                  setBusy(null);
                  setError(res.error);
                  return;
                }
                router.push("/marketing/settings#accounts");
                router.refresh();
              }}
            >
              <span className="min-w-0">
                <span className="block text-sm font-medium text-charcoal">{page.name}</span>
                <span className="block text-sm text-charcoal/70">{page.instagramAccountName ? `Instagram: @${page.instagramAccountName}` : "No Instagram account linked"}</span>
              </span>
              <span className="shrink-0 text-sm font-medium text-charcoal">{busy === page.id ? "Connecting…" : "Use this Page"}</span>
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-sm text-charcoal">
          {error}
        </p>
      )}
    </div>
  );
}
