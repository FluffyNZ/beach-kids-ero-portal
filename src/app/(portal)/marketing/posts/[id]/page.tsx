import { notFound } from "next/navigation";
import { EditorHeader } from "@/components/marketing/editor-header";
import { PostEditor } from "@/components/marketing/post-editor";
import { getIdeaGuidance, getMarketingConnections, getMarketingPostById, getMarketingSchemaSupport, getPublishingSetup } from "@/lib/data/marketing";
import { displayTitle, postState } from "@/lib/marketing/post-state";
import { todayIso } from "@/lib/marketing/timezone";
import { getPhotoAccess } from "@/lib/data/photo-access";

export const metadata = { title: "Marketing post" };

export const dynamic = "force-dynamic";
// "Publish now" and "Retry" call Facebook/Instagram from this page.
export const maxDuration = 60;

export default async function MarketingPostPage({ params }: { params: { id: string } }) {
  const [post, connections, schema, access] = await Promise.all([getMarketingPostById(params.id), getMarketingConnections(), getMarketingSchemaSupport(), getPhotoAccess()]);
  if (!post) notFound();
  const idea = await getIdeaGuidance(post.suggestionKey);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 [contain:inline-size]">
      <EditorHeader title={displayTitle(post)} state={postState(post, Date.now())} />
      <PostEditor
        key={post.id}
        post={post}
        connections={connections}
        idea={idea}
        aiAvailable={getPublishingSetup().aiKey}
        titleSupported={schema.titles}
        suggestionKey={post.suggestionKey}
        todayNz={todayIso()}
        photosAvailable={access.ready && (access.manage || access.view)}
        canConfirmPeople={access.approveExternal}
      />
    </div>
  );
}
