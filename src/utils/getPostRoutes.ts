import { getCollection, type CollectionEntry } from "astro:content";
import { getPostSlug } from "./getPostPaths";
import { getRelativeLocaleUrl } from "astro:i18n";
import { getSortedPosts } from "./getSortedPosts";

type Post = CollectionEntry<"posts" | "translations">;
type Locale = "ja" | "en";
type AdjacentPost = Pick<Post, "id" | "filePath"> & { title: string };

export type PostPageProps = {
  post: Post;
  prevPost: AdjacentPost | null;
  nextPost: AdjacentPost | null;
  alternates?: Record<Locale, string>;
  sourcePubDatetime?: Date;
};

function postSlug(post: Post) {
  return getPostSlug(post.id, post.filePath);
}

function adjacentPost(post: Post | undefined): AdjacentPost | null {
  return post
    ? { id: post.id, filePath: post.filePath, title: post.data.title }
    : null;
}

async function getPostEditions() {
  const [originals, translations] = await Promise.all([
    getCollection("posts"),
    getCollection("translations"),
  ]);
  const sourceBySlug = new Map(
    originals
      .filter(post => post.data.lang === "ja")
      .map(post => [postSlug(post), post])
  );
  for (const translation of translations) {
    if (!sourceBySlug.has(postSlug(translation))) {
      throw new Error(
        `English translation has no Japanese source: ${translation.filePath}`
      );
    }
  }

  const ja = getSortedPosts(originals);
  const publishedSources = new Set(ja.map(postSlug));
  const en = getSortedPosts(translations).filter(post =>
    publishedSources.has(postSlug(post))
  );

  return { ja, en, sourceBySlug };
}

export async function getEnglishPosts() {
  return (await getPostEditions()).en;
}

export async function getPostRoutes(locale: Locale) {
  const editions = await getPostEditions();
  const translatedSlugs = new Set(editions.en.map(postSlug));
  const posts = editions[locale];

  return posts.map((post, index) => {
    const slug = postSlug(post);
    const alternates = translatedSlugs.has(slug)
      ? {
          ja: getRelativeLocaleUrl("ja", `${slug}/`),
          en: getRelativeLocaleUrl("en", `${slug}/`),
        }
      : undefined;

    return {
      params: { slug },
      props: {
        post,
        prevPost: adjacentPost(posts[index - 1]),
        nextPost: adjacentPost(posts[index + 1]),
        alternates,
        sourcePubDatetime:
          locale === "en"
            ? editions.sourceBySlug.get(slug)?.data.pubDatetime
            : undefined,
      } satisfies PostPageProps,
    };
  });
}
