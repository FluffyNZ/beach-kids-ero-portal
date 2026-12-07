import Link from "next/link";
import { MarketingNav } from "@/components/marketing/marketing-nav";
import { PageHeader } from "@/components/ui/page-header";

/** The shared frame for Marketing pages: section navigation, then the
 * title with Marketing settings and the main Create post action. */
export function MarketingPage({
  title,
  description,
  actions,
  showSettings = true,
  children,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  showSettings?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 [contain:inline-size]">
      <MarketingNav />
      <PageHeader
        title={title}
        description={description}
        actions={
          <>
            {actions}
            {showSettings && (
              <Link href="/marketing/settings" className="btn-secondary">
                Marketing settings
              </Link>
            )}
            <Link href="/marketing/posts/new" className="btn-primary">
              Create post
            </Link>
          </>
        }
      />
      {children}
    </div>
  );
}
