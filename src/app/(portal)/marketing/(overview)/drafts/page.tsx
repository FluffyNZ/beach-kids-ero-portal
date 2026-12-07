import { redirect } from "next/navigation";

// Drafts now live in Posts, filtered to drafts.
export default function MarketingDraftsRedirect() {
  redirect("/marketing/posts?status=draft");
}
