import rss from "@astrojs/rss";
import { getEnglishPosts } from "@/utils/getPostRoutes";
import { getPostUrl } from "@/utils/getPostPaths";
import config from "@/config";

export async function GET() {
  const posts = await getEnglishPosts();

  return rss({
    title: `${config.site.title} (English)`,
    description:
      "Engineering notes on cloud infrastructure, AI agents, and running production systems.",
    site: new URL("en/", config.site.url).href,
    customData: "<language>en</language>",
    items: posts.map(({ data, id, filePath }) => ({
      link: getPostUrl(id, filePath, "en"),
      title: data.title,
      description: data.description,
      pubDate: new Date(data.pubDatetime),
    })),
  });
}
