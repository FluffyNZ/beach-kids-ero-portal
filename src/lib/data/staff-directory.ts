import "server-only";
import { createClient } from "@/lib/supabase/server";
import { policeVetOnFile } from "@/lib/data/police-vets";
import { safetyCheckOnFile } from "@/lib/data/safety-checks";
import { categoriesOnFile } from "@/lib/staff-required-documents";
import { loadTeacherCertificates } from "@/lib/certificates/load";
import { nzTodayDateString } from "@/lib/utils";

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
  /** The newest document in each category that has an expiry date. An older, replaced version never counts. */
  expiries: Map<string, { category: string; expiry: string }[]>;
  /** Teaching Council practising certificates from the registration records (not the old notes, which are documents already counted above). */
  certificates: Map<string, { label: string; expiry: string }>;
  hasAvailability: Set<string>;
};

export async function getStaffDirectoryExtras(staffIds: string[]): Promise<StaffDirectoryExtras> {
  const result: StaffDirectoryExtras = { categories: new Map(), expiries: new Map(), certificates: new Map(), hasAvailability: new Set() };
  if (staffIds.length === 0) return result;
  const supabase = createClient();
  const [{ data: docs }, { data: availability }, vetOnFile, checkOnFile, certs] = await Promise.all([
    supabase.from("staff_documents").select("staff_id, category, expiry_date, uploaded_at").in("staff_id", staffIds),
    supabase.from("staff_availability").select("staff_id").in("staff_id", staffIds),
    policeVetOnFile().catch(() => null),
    safetyCheckOnFile().catch(() => null),
    loadTeacherCertificates(supabase, nzTodayDateString()).catch(() => null),
  ]);
  const uploaded = new Map<string, string[]>();
  const newest = new Map<string, { category: string; expiry: string | null; uploadedAt: string }>();
  (docs ?? []).forEach((d) => {
    const id = d.staff_id as string;
    uploaded.set(id, [...(uploaded.get(id) ?? []), d.category as string]);
    const key = `${id}|${d.category}`;
    const had = newest.get(key);
    const at = String(d.uploaded_at ?? "");
    if (!had || at > had.uploadedAt) newest.set(key, { category: d.category as string, expiry: (d.expiry_date as string | null) ?? null, uploadedAt: at });
  });
  newest.forEach((d, key) => {
    if (!d.expiry) return;
    const id = key.split("|")[0];
    result.expiries.set(id, [...(result.expiries.get(id) ?? []), { category: d.category, expiry: d.expiry }]);
  });
  (certs ?? new Map()).forEach((c, id) => {
    if (c.source === "records" && c.expiry && staffIds.includes(id)) result.certificates.set(id, { label: c.label, expiry: c.expiry });
  });
  staffIds.forEach((id) => {
    const onFile = categoriesOnFile(uploaded.get(id) ?? [], vetOnFile?.has(id) ?? false, checkOnFile?.has(id) ?? false);
    if (onFile.size > 0) result.categories.set(id, onFile);
  });
  (availability ?? []).forEach((a) => result.hasAvailability.add(a.staff_id as string));
  return result;
}
