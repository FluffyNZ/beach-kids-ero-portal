"use client";

import { useState } from "react";
import { NewStaffModal } from "./new-staff-modal";
import { PlusIcon } from "@/components/icons";

export function NewStaffButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-primary min-h-[44px] whitespace-nowrap rounded-xl px-3.5 sm:px-4" onClick={() => setOpen(true)} data-add-staff>
        <PlusIcon className="h-4 w-4" />
        <span>
          Add staff<span className="max-sm:hidden"> member</span>
        </span>
      </button>
      <NewStaffModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}
