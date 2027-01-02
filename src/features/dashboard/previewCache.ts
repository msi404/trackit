import type { Query, QueryCache } from "@tanstack/react-query";

// Keep recently viewed, encoded previews in memory. Active readers retain their images.
export const limitPreviewCache = (
  cache: QueryCache,
  budget = 128 * 1024 * 1024,
) => {
  const idle = new Map<Query, number>();
  let size = 0;
  return cache.subscribe(({ type, query }) => {
    const [source, kind] = query.queryKey;
    if (source !== "jira" || kind !== "attachment") return;
    if (
      !["removed", "observerAdded", "observerRemoved", "updated"].includes(type)
    )
      return;
    size -= idle.get(query) ?? 0;
    idle.delete(query);
    if (
      type === "removed" ||
      query.getObserversCount() ||
      query.state.fetchStatus !== "idle"
    )
      return;
    const preview = query.state.data as { src: string } | undefined;
    if (!preview) return;
    idle.set(query, preview.src.length);
    size += preview.src.length;
    for (const oldest of idle.keys()) {
      if (size <= budget) break;
      cache.remove(oldest);
    }
  });
};
