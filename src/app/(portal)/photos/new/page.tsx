import { MomentComposer } from "@/components/moments/moment-composer";
import { getComposerContext, getPostForComposer } from "@/lib/data/moments";
import { isUuid } from "@/lib/photos/rules";

export const metadata = { title: "Share a moment" };
export const dynamic = "force-dynamic";

/** Share a moment (Photos stage 3): staff with "Upload photos", and managers. */
export default async function NewMomentPage({ searchParams = {} }: { searchParams?: Record<string, string | undefined> }) {
  const ctx = await getComposerContext();
  if (!ctx) {
    return (
      <p className="card mx-auto max-w-lg p-5 text-sm text-charcoal/70" data-photos-refused>
        Your login can&apos;t share moments. An admin can switch on photo uploads in Photos → Settings.
      </p>
    );
  }
  const post = isUuid(searchParams.draft) ? await getPostForComposer(searchParams.draft) : null;
  if (isUuid(searchParams.draft) && !post) {
    return (
      <p className="card mx-auto max-w-lg p-5 text-sm text-charcoal/70" data-moment-missing>
        That moment couldn&apos;t be found. It may have been thrown away, or it isn&apos;t yours.
      </p>
    );
  }
  return <MomentComposer key={post?.id ?? "new"} ctx={ctx} post={post} backHref="/photos?view=feed" feedHref="/photos?view=feed" />;
}
