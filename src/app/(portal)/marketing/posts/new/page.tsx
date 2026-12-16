import { EditorHeader } from "@/components/marketing/editor-header";
import { PostEditor } from "@/components/marketing/post-editor";
import { getMarketingConnections, getMarketingSchemaSupport, getPublishingSetup } from "@/lib/data/marketing";
import { todayIso } from "@/lib/marketing/timezone";
import { getPhotoAccess } from "@/lib/data/photo-access";

export const metadata = { title: "New marketing post" };

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** A new post. Nothing is saved until there's a title, caption or photo,
 * so opening this and leaving doesn't create an empty draft. */
export default async function NewMarketingPostPage() {
  const [connections, schema, access] = await Promise.all([getMarketingConnections(), getMarketingSchemaSupport(), getPhotoAccess()]);
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 [contain:inline-size]">
      <EditorHeader title="New post" state={null} />
      <PostEditor
        post={null}
        connections={connections}
        idea={null}
        aiAvailable={getPublishingSetup().aiKey}
        titleSupported={schema.titles}
        photosAvailable={access.ready && (access.manage || access.view)}
        canConfirmPeople={access.approveExternal}
        suggestionKey={null}
        todayNz={todayIso()}
      />
    </div>
  );
}
