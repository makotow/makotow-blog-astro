## Summary

<!-- What changed, and why? -->

## Checks

- [ ] `npm run format:check`
- [ ] `npm run lint`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] `npm run verify:migration`
- [ ] `npm run review:content`
- [ ] `npm run verify:links`
- [ ] `npm run lhci` if the change affects layout, assets, or client-side behavior

## URL Safety

- [ ] Existing `/YYYY/MM/DD/:slug/` article URLs are unchanged, or redirects were added intentionally.
- [ ] English edition pages (`/en/`, `/en/rss.xml`, and any `/en/YYYY/MM/DD/:slug/` translations) keep valid canonical and bidirectional `hreflang` links.
- [ ] RSS, sitemap, and Cloudflare `_redirects` still build correctly.
- [ ] Any changed `ogImage` values were checked in both metadata and article cover rendering.

## Preview

<!-- Add Cloudflare Pages preview URL after CI creates one. -->
