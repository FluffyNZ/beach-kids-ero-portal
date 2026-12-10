"use client";

import Link from "next/link";
import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { PlusIcon } from "@/components/icons";
import { QuickCapture } from "@/components/tasks/quick-capture";
import { taskTitle } from "@/lib/tasks/order";
import type { TaskRow } from "@/lib/tasks/types";

/**
 * "+ Quick task" on Home: the same "What needs doing?" box as Tasks, saving
 * to the same Inbox, without leaving Home.
 */
export function QuickTaskButton() {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<TaskRow[]>([]);

  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)} data-home-quick-task>
        <PlusIcon className="h-4 w-4" />
        Quick task
      </button>
      <Modal
        open={open}
        onClose={() => {
          setOpen(false);
          setSaved([]);
        }}
        title="Quick task"
      >
        <div className="flex flex-col gap-3" data-home-quick-sheet>
          <p className="text-sm text-charcoal/70">Type it or take a photo — it goes to the Inbox in Tasks to organise later.</p>
          <QuickCapture compact autoFocus idPrefix="home-qc" onSaved={(t) => setSaved((s) => [t, ...s])} />
          {saved.length > 0 && (
            <div className="rounded-xl bg-canvas px-3 py-2 text-sm" data-home-saved>
              <p className="font-medium text-charcoal">Saved to the Inbox</p>
              <ul className="mt-1 list-disc pl-5 text-charcoal/80">
                {saved.slice(0, 5).map((t) => (
                  <li key={t.id}>{taskTitle(t.description)}{t.photos.length ? " (with photo)" : ""}</li>
                ))}
              </ul>
              <Link href="/actions" className="mt-1 inline-block font-medium text-lilac-700 underline-offset-4 hover:underline" data-open-inbox>
                Open the Inbox
              </Link>
            </div>
          )}
          <button
            type="button"
            className="btn-ghost self-end"
            onClick={() => {
              setOpen(false);
              setSaved([]);
            }}
            data-home-quick-done
          >
            Done
          </button>
        </div>
      </Modal>
    </>
  );
}
