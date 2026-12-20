import { REQUIRED_STAFF_DOCUMENT_CATEGORIES, REQUIRED_QUALIFIED_DOCUMENT_CATEGORIES, STAFF_DOCUMENT_CATEGORIES } from "@/lib/constants";
import type { StaffDocumentCategory } from "@/lib/supabase/database.types";

/** Every category a staff document can be moved to, in the order the
 * profile shows them: required ones first, then the optional ones. The two
 * older CV categories are left out (an existing document keeps its own). */
export const STAFF_EDITABLE_DOCUMENT_CATEGORIES: StaffDocumentCategory[] = Array.from(
  new Set<StaffDocumentCategory>([...REQUIRED_STAFF_DOCUMENT_CATEGORIES, ...REQUIRED_QUALIFIED_DOCUMENT_CATEGORIES, ...STAFF_DOCUMENT_CATEGORIES])
);
