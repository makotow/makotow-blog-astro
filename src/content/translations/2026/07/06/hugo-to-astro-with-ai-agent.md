---
author: "makotow"
pubDatetime: 2026-12-13T00:00:00+09:00
title: "From Hugo to Astro: Migrating a Blog with an AI Agent"
description: "How I used an AI agent to migrate this blog from Hugo to Astro while preserving URLs, RSS, and Cloudflare deployment checks."
timezone: "Asia/Tokyo"
tags:
  - astro
  - hugo
  - cloudflare
  - ai-agent
---

I moved this blog from Hugo to Astro. The migration involved familiar work: converting Markdown, choosing a theme, and setting up deployment. This time I delegated most of the implementation to an AI agent. I set the direction, reviewed the results, and handled the checks in Cloudflare and GitHub. The agent took on much of the code, verification scripts, CI configuration, Cloudflare Workers Static Assets setup, and updates to the migration plan.

The migration became an experiment in how to operate a small production system with an AI agent.

## What the migration had to preserve

The Hugo blog had 57 posts. The public URLs followed `/YYYY/MM/DD/:slug/`, and older `/post/YYYY/MM/DD/:slug/` links and Hugo aliases were still in use.

I chose three priorities:

- Preserve the entire article archive.
- Keep existing links and RSS subscriptions working.
- Make future changes verifiable in CI and preview deployments.

I chose AstroPaper as the base. Its article layout, RSS, sitemap, search, and social metadata gave me a starting point, and Tailwind made the theme straightforward to adjust. I used the new theme's design and adapted its routing to generate articles at their existing dated URLs.

## Verify the URLs against the deployed site

I made the migration contract testable:

- All 57 post URLs return HTTP 200.
- Legacy `/post/...` links and Hugo aliases return HTTP 301 to their destinations.
- `/index.xml` redirects to `/rss.xml`.
- The build produces a sitemap and an RSS feed.

Cloudflare Workers Static Assets uses the redirect rules copied from `public/_redirects` into the build output. The migration check eventually passed against the production domain:

```text
VERIFY_BASE_URL=https://blog.makotow.net npm run verify:migration

Migration URL check: PASS
Posts: 57
Canonical HTTP OK: 57/57
Redirect rules OK: 108/108
Redirect targets OK: 108/108
```

## Put CI in place during the migration

By the middle of the migration, GitHub Actions was running the following checks for every pull request:

- `npm run format:check`
- `npm run lint`
- `npm run build`
- `npm run verify:migration`
- `npm run review:content`
- `npm run verify:links`

I also required the Cloudflare Workers Builds check, so builds and deployment previews had to pass before a change could reach `main`. I set required approvals to zero because I maintain the blog on my own and GitHub does not let me approve my own pull requests. The required checks were the gate I could operate consistently.

## Deploy the static build on Cloudflare

I initially expected to use Cloudflare Pages, but the UI required a deploy command and did not offer an output directory field. The workflow I was looking at was Workers Builds with Static Assets. The Astro build was entirely static, so I configured Wrangler to serve the compiled files without an Astro adapter:

```jsonc
{
  "name": "makotow-blog-astro",
  "compatibility_date": "2026-07-05",
  "workers_dev": true,
  "preview_urls": true,
  "assets": {
    "directory": "./dist",
    "not_found_handling": "404-page",
  },
}
```

I first tried declaring `blog.makotow.net` as a custom-domain route in `wrangler.jsonc`. Preview passed, but the Workers build for `main` failed. I ended up attaching the domain in the Cloudflare dashboard under Domains & Routes. That let me manage static deployments separately from domain attachment.

## What I would delegate again

The biggest gain was how quickly the verification work accumulated. After the Markdown conversion, the agent could implement checks for URLs, redirects, RSS, images, and internal links, fix failures, update the plan, and rerun the checks. Those checks are now part of how I operate the blog.

Visual review still caught a real issue. A post's `ogImage` appeared in its social metadata, but the cover image was missing from the rendered article. The automated checks I had at that point did not cover that expectation.

The operating workflow now runs from writing an article to opening a pull request, reviewing the preview, checking CI, and merging to `main`. The migration taught me to give the agent work whose results can be checked and to decide where human review adds evidence the automated checks do not capture. A blog was a manageable place to learn that.
