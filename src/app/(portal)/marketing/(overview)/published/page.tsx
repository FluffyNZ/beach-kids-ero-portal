import { redirect } from "next/navigation";

// Published posts now live in Posts, filtered to published.
export default function MarketingPublishedRedirect() {
  redirect("/marketing/posts?status=published");
}
