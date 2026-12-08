"use client";

import { useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { useUnsavedChanges } from "@/components/checklist/unsaved-guard";

/** Changes the signed-in account's password (Supabase Auth), as before. */
export function ChangePasswordForm() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ type: "error" | "success"; text: string } | null>(null);
  useUnsavedChanges("settings-password", "New password", Boolean(password || confirm));

  return (
    <form
      aria-label="Change password"
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setMessage(null);

        if (password.length < 8) {
          setMessage({ type: "error", text: "Use at least 8 characters." });
          return;
        }
        if (password !== confirm) {
          setMessage({ type: "error", text: "The two passwords don't match." });
          return;
        }

        startTransition(async () => {
          const supabase = createClient();
          const { error } = await supabase.auth.updateUser({ password });
          if (error) {
            setMessage({ type: "error", text: `Not changed. ${error.message}` });
            return;
          }
          setPassword("");
          setConfirm("");
          setMessage({ type: "success", text: "Password changed. Use it next time you sign in." });
        });
      }}
    >
      <div className="grid max-w-md grid-cols-1 gap-3">
        <div>
          <label className="label" htmlFor="new-password">
            New password
          </label>
          <input
            id="new-password"
            type="password"
            className="input"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setMessage(null);
            }}
            autoComplete="new-password"
            minLength={8}
            required
          />
          <p className="mt-1 text-xs text-charcoal/70">At least 8 characters.</p>
        </div>
        <div>
          <label className="label" htmlFor="confirm-password">
            Confirm new password
          </label>
          <input
            id="confirm-password"
            type="password"
            className="input"
            value={confirm}
            onChange={(e) => {
              setConfirm(e.target.value);
              setMessage(null);
            }}
            autoComplete="new-password"
            minLength={8}
            required
          />
        </div>
      </div>

      <div className="flex flex-col gap-3 border-t border-charcoal/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p aria-live="polite" className="min-h-[1.25rem] text-sm">
          {message && (
            <span role={message.type === "error" ? "alert" : "status"} className={message.type === "error" ? "font-medium text-status-action" : "text-charcoal"}>
              {message.text}
            </span>
          )}
        </p>
        <button type="submit" disabled={pending || !password} className="btn-primary min-h-[44px]">
          {pending ? "Changing…" : "Change password"}
        </button>
      </div>
    </form>
  );
}
