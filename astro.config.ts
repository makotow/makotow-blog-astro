import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { defineConfig, envField, svgoOptimizer } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import { unified } from "@astrojs/markdown-remark";
import remarkToc from "remark-toc";
import remarkCollapse from "remark-collapse";
import rehypeCallouts from "rehype-callouts";
import {
  transformerNotationDiff,
  transformerNotationHighlight,
  transformerNotationWordHighlight,
} from "@shikijs/transformers";
import { transformerFileName } from "./src/utils/transformers/fileName";
import rehypeTableScroll from "./src/utils/rehypeTableScroll";
import config from "./astro-paper.config";

function emitEn404Page(): AstroIntegration {
  return {
    name: "emit-en-404-page",
    hooks: {
      "astro:build:done": async ({ dir }) => {
        const distDir = fileURLToPath(dir);
        const generatedPath = path.join(distDir, "en", "404", "index.html");
        const targetPath = path.join(distDir, "en", "404.html");
        if (fs.existsSync(generatedPath)) {
          await fs.promises.rename(generatedPath, targetPath);
          await fs.promises.rm(path.join(distDir, "en", "404"), {
            recursive: true,
            force: true,
          });
        }
      },
    },
  };
}

export default defineConfig({
  site: config.site.url,
  // Astro 7 defaults to JSX whitespace semantics. Preserve the Astro 6 HTML
  // behavior so Japanese/English inline boundaries and navigation labels do
  // not collapse during this framework-only upgrade.
  compressHTML: true,
  image: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "raw.githubusercontent.com",
        pathname:
          "/carlosbaraza/web-assembly-logo/master/dist/logo/web-assembly-logo-512px.png",
      },
    ],
  },
  integrations: [
    mdx(),
    sitemap({
      filter: page =>
        config.features?.showArchives !== false || !page.endsWith("/archives/"),
      i18n: {
        defaultLocale: "ja",
        locales: {
          ja: "ja",
          en: "en",
        },
      },
    }),
    emitEn404Page(),
  ],
  i18n: {
    locales: ["ja", "en"],
    defaultLocale: "ja",
    routing: {
      prefixDefaultLocale: false,
    },
  },
  markdown: {
    processor: unified({
      remarkPlugins: [
        remarkToc,
        [remarkCollapse, { test: "Table of contents" }],
      ],
      rehypePlugins: [rehypeCallouts, rehypeTableScroll],
    }),
    shikiConfig: {
      themes: { light: "min-light", dark: "vitesse-dark" },
      defaultColor: false,
      wrap: false,
      transformers: [
        transformerFileName({ style: "v2", hideDot: false }),
        transformerNotationHighlight(),
        transformerNotationWordHighlight(),
        transformerNotationDiff({ matchAlgorithm: "v3" }),
      ],
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
  env: {
    schema: {
      PUBLIC_GOOGLE_SITE_VERIFICATION: envField.string({
        access: "public",
        context: "client",
        optional: true,
      }),
      PUBLIC_GA_MEASUREMENT_ID: envField.string({
        access: "public",
        context: "client",
        optional: true,
      }),
    },
  },
  experimental: {
    svgOptimizer: svgoOptimizer(),
  },
});
