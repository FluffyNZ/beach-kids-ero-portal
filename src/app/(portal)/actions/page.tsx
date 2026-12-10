import { redirect } from "next/navigation";

// Tasks lives at /tasks (matching the sidebar). /actions keeps working for
// old bookmarks and links, carrying any query (e.g. ?open=…, ?view=completed).
export default function OldTasksAddress({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams ?? {})) {
    if (Array.isArray(value)) value.forEach((v) => qs.append(key, v));
    else if (value !== undefined) qs.append(key, value);
  }
  const query = qs.toString();
  redirect(`/tasks${query ? `?${query}` : ""}`);
}
