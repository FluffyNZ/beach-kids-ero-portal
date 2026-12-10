import { redirect } from "next/navigation";

export const metadata = { title: "Marketing posts" };

// Published posts now live in Posts, filtered to published.
export default function MarketingPublishedRedirect() {
  redirect("/marketing/posts?status=published");
}
