import type { CollectionEntry } from "astro:content";
import { postFilter } from "./postFilter";

/**
 * Returns posts that are eligible to be shown to users, sorted by published date
 * descending. Hugo migration keeps `lastmod`, but listing order should preserve
 * the original publication chronology.
 *
 * Note: filtering respects drafts and scheduled posts via `postFilter()`.
 */
export function getSortedPosts<
  T extends CollectionEntry<"posts" | "translations">,
>(posts: T[]) {
  return posts.filter(postFilter).sort((a, b) => {
    const timeDiff =
      Math.floor(new Date(b.data.pubDatetime).getTime() / 1000) -
      Math.floor(new Date(a.data.pubDatetime).getTime() / 1000);
    if (timeDiff !== 0) return timeDiff;
    return (b.filePath ?? b.id).localeCompare(a.filePath ?? a.id, "en");
  });
}
