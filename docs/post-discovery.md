# Related posts, view counts and popular posts

Astro renders all three features into static HTML. Related posts depend only on the published manuscripts. View counts and rankings use an optional Google Analytics 4 (GA4) report. Rendering these features adds no browser requests or tracking events.

## Display rules

| Condition | Rendered result |
| --- | --- |
| No published posts | The home page and archive show an empty state with a link to About. The build skips the report. |
| No matching articles | The article has no related posts section or heading. |
| A post has a positive view count | Its list card and article page show the count and reporting dates. A missing or zero count leaves no label. |
| At least two published posts have positive counts | The sidebar shows up to five popular posts, ordered by descending views. |

Both languages use the [original post's slug, publication date, tags and category](languages.md). A draft or missing original excludes both versions. An English link to an untranslated post uses the English route, the Japanese title and a “Japanese only” label. The lists use `data-pagefind-ignore` so titles from other posts stay out of the current page's search text.

## Related posts

[Post path generation](../src/utils/content-utils.ts) supplies each article with up to three [related posts](../src/utils/post-discovery.ts). The article itself and drafts are ineligible. A candidate must share a tag or a nonempty category with the article. No unrelated posts fill spare slots.

Tag and category comparisons use Unicode NFKC normalization, trim surrounding whitespace and ignore case. Empty and duplicate tags add no weight. More distinct shared tags rank first. A matching category breaks ties. Both related and popular posts resolve remaining ties by publication date, newest first, then by slug in ascending order.

The [article section](../src/components/posts/RelatedPosts.astro) shows up to two shared tags per link. A category-only match shows its category instead. The [popular posts widget](../src/components/widget/PopularPosts.astro) persists across same-language Swup visits, so its ranking is independent of the current article.

## View aggregation

All routes and locales share one report promise per production build. The [GA4 reader](../src/utils/ga4-post-views.ts) requests [`screenPageViews` by `pagePath`](https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema) for article paths on `necofuryai.dev`. Repeat views count. The [reporting period](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/DateRange) covers the 30 complete calendar days ending yesterday in the property's time zone. The displayed dates and counts stay fixed until the next deployment.

The reader decodes path segments, accepts an optional trailing slash and sums `/posts/<slug>/` and `/en/posts/<slug>/`, including Japanese fallback views. Only published slugs count. Malformed paths, deleted posts and unknown slugs are ignored.

Local builds and pull requests skip the report. If the report is unavailable, incomplete, sampled or contains invalid counts for published posts, the build omits counts and rankings. Related posts remain available. The raw report and authentication data stay out of the generated site.

## Verification

[Selection tests](../tests/unit/post-discovery.test.mjs) cover matching, ranking and language fallbacks. [Report tests](../tests/unit/ga4-post-views.test.mjs) use simulated responses. [Publication tests](../tests/ui/discovery.spec.ts) compare related links with published manuscripts in both languages. Local and PR builds omit view counts and the [home page tests](../tests/ui/pages.spec.ts) check that no ranking is shown.
