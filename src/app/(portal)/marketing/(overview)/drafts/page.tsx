import { redirect } from "next/navigation";

export const metadata = { title: "Marketing posts" };

// Drafts now live in Posts, filtered to drafts.
export default function MarketingDraftsRedirect() {
  redirect("/marketing/posts?status=draft");
}
