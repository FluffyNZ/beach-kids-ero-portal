import Link from "next/link";
import { PlusIcon } from "@/components/icons";
import type { RosterRoom } from "@/lib/types";

/** Opens Add child — the first section of the child's enrolment record. */
export function NewChildButton(_props: { rooms?: RosterRoom[]; billPayerOptions?: Array<{ id: string; full_name: string }> }) {
  return (
    <Link href="/children/new" className="btn-primary" data-add-child>
      <PlusIcon className="h-4 w-4" />
      Add child
    </Link>
  );
}
