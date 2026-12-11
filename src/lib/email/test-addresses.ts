import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { authorisedTestAddresses } from "@/lib/email/test-email";

/** Who "Send test email" may deliver to: Earlydesk account emails (yours
 * first, the default) plus any extra addresses set in EMAIL_TEST_ADDRESSES.
 * Never a family's address unless it's deliberately listed there. */
export async function getAuthorisedTestAddresses(): Promise<string[]> {
  const supabase = createClient();
  const [me, { data }] = await Promise.all([getCurrentProfile(), supabase.from("profiles").select("email, role")]);
  const accounts = ((data ?? []) as Array<{ email: string | null; role: string | null }>)
    .filter((p) => p.role === "admin" || p.role === "manager")
    .map((p) => p.email ?? "");
  return authorisedTestAddresses({ me: (me as { email?: string } | null)?.email ?? null, accounts, extra: process.env.EMAIL_TEST_ADDRESSES });
}
