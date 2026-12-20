import "server-only";
import { createClient } from "@/lib/supabase/server";
import { policeVetOnFile } from "@/lib/data/police-vets";
import { safetyCheckOnFile } from "@/lib/data/safety-checks";
import { categoriesOnFile } from "@/lib/staff-required-documents";

// Extra, read-only facts the Staff directory needs per person that the
// staff list itself doesn't carry: which document categories are on file
// (to name what's missing), each document's expiry (to count renewals
// due), and whether weekly availability has ever been saved. Same tables
// and the same logged-in client as getStaffList.
//
// "On file" is worked out by categoriesOnFile, the same function the staff
// list and each profile use: a Police vet result kept in protected storage
// (0137) counts as Police Verification on file. Only whether one exists is
// read here; the result itself stays where it is.

export type StaffDirectoryExtras = {
  categories: Map<string, Set<string>>;
  expiries: Map<string, string[]>;
  hasAvailability: Set<string>;
};

export async function getStaffDirectoryExtras(staffIds: string[]): Promise<StaffDirectoryExtras> {
  const result: StaffDirectoryExtras = { categories: new Map(), expiries: new Map(), hasAvailability: new Set() };
  if (staffIds.length === 0) return result;
  const supabase = createClient();
  const [{ data: docs }, { data: availability }, vetOnFile, checkOnFile] = await Promise.all([
    supabase.from("staff_documents").select("staff_id, category, expiry_date").in("staff_id", staffIds),
    supabase.from("staff_availability").select("staff_id").in("staff_id", staffIds),
    policeVetOnFile().catch(() => null),
    safetyCheckOnFile().catch(() => null),
  ]);
  const uploaded = new Map<string, string[]>();
  (docs ?? []).forEach((d) => {
    const id = d.staff_id as string;
    uploaded.set(id, [...(uploaded.get(id) ?? []), d.category as string]);
    if (d.expiry_date) {
      const list = result.expiries.get(id) ?? [];
      list.push(d.expiry_date as string);
      result.expiries.set(id, list);
    }
  });
  staffIds.forEach((id) => {
    const onFile = categoriesOnFile(uploaded.get(id) ?? [], vetOnFile?.has(id) ?? false, checkOnFile?.has(id) ?? false);
    if (onFile.size > 0) result.categories.set(id, onFile);
  });
  (availability ?? []).forEach((a) => result.hasAvailability.add(a.staff_id as string));
  return result;
}
