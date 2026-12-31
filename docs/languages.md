# Japanese and English pages

The default language is Japanese. English pages use the same paths prefixed with `/en/`. For example, `/about/` and `/en/about/` share the template in `src/pages/about.astro`. The English wrapper in `src/pages/en/` renders it at the second URL. Keep both paths in [the shared route cases](../tests/ui/routes.ts).

## Translating a post

1. Keep the Japanese post in `src/content/posts/<slug>.md`. Put its English translation in `src/content/posts/en/<slug>.md` with the same filename and subdirectories. See the two versions of `hello-world.md`.
2. Translate the title, description and body. Set `lang: en` and keep `published` equal to the original date. Set `draft: true` while the translation is in progress.
3. Link to the English versions of other pages where available. Check relative links to images from the translated file’s directory. Keep code identifiers and URLs intact.
4. Review both versions together when correcting technical content. The build does not translate text or update translations automatically.

The original controls the publication date, tags, category and series membership. These shared values keep archive filters, pagination and series order aligned. The promotion disclosure applies to the translation if either file sets `promotion: true`.

The displayed manuscript supplies the description and optional `updated` date. If the description is blank, the page uses the first paragraph or, when no paragraph exists, the title. The byline and `BlogPosting` data include the update only when its calendar date is later than the original publication date.

A missing or draft original hides both versions in production. Until an English translation is published, the English route labels the article as Japanese only, displays the original, and points its canonical URL to the Japanese page. Only translated pairs have alternate language links in the page head. English search excludes fallback pages.

The [post footer](../src/components/posts/PostActions.astro) shows the language and file path of the displayed manuscript and links to its GitHub editor. On an English fallback page, the controls stay in English and point to the Japanese manuscript and canonical URL.

The original post's `reactionId` identifies its emoji reactions. Keep the UUID from `pnpm new-post` when renaming a post. Omit it from translations. English translations and fallback pages both use the original's ID.

To link a post or Bit to [GitHub Discussions](bits-reactions.md), set `discussionNumber` to the positive integer at the end of its `necofuryai/blog-comments` discussion URL. Include it only in the Japanese original. Never reuse a number for another post or Bit thread. Both language versions and fallback pages link to the same discussion. Omitting the number hides the link without affecting reactions.

**Share** opens the device’s share sheet with the post title and canonical URL. Cancelling leaves **Share** available. If sharing is unavailable or fails, readers can choose **Copy URL** or use direct links to X and Hatena Bookmark. They can retry **Share** after a failure. If the browser blocks clipboard access, the canonical URL is selected for manual copying. The direct links also work without JavaScript. The [Google Favorites link](https://developers.google.com/search/docs/appearance/favorites) uses the same site domain in both languages.

Choose **集中読書** or **Focus mode** next to the reading time to center the article and hide the site navigation and sidebar. The toolbar offers a table of contents when the post has at least two eligible headings. Press Escape to close an open panel first, then press it again to return to the regular layout. Focus mode applies only to the current visit. The translation notice, promotion disclosure, and license remain visible.

The feeds at `/rss.xml` and `/en/rss.xml` combine all published posts and Bits in their own language, newest first. The sitemap uses the English feed’s permalinks to exclude untranslated detail pages. If you limit feed length, change the sitemap filter at the same time.

Markdown images resolve relative to each manuscript, including translations and posts with custom slugs. [The image plugin](../src/plugins/rehype-feed-images.mjs) marks local images with their index in Astro's collected paths. For entries with images, the RSS endpoint uses `experimental_AstroContainer` at build time to match those paths to the optimized URLs in the rendered HTML. When upgrading Astro, check that the indices still match and the feeds use the same images as the published pages.

## Math styles

The [KaTeX plugin](../src/plugins/rehype-katex-styles.mjs) records whether the rendered Markdown contains inline or display math. When rendering a new Markdown page, pass `remarkPluginFrontmatter.hasKatex` from the displayed entry to [MainGridLayout](../src/layouts/MainGridLayout.astro). An English fallback uses the Japanese entry's flag. A Bits list checks every rendered thread, including collapsed parts.

Keep the [math stylesheet](../src/styles/markdown/katex.css) separate from the global CSS. Its link in the document head works without JavaScript and follows Swup visits. Article cards and other lists showing only excerpts do not need it.

## Article series

Use the [series fields](../CONTRIBUTING.md#記事をシリーズにまとめる) in Japanese originals. English pages reuse the same IDs and part numbers. They show the shared `titleEn` when supplied, otherwise the Japanese series title. An untranslated installment links to its English fallback route and carries the “Japanese only” label.

The first published installment creates `/series/`, `/en/series/` and the corresponding pages for its series ID. The catalog lists series by the most recent publication date. Each series lists published installments by `order`, preserving gaps. Drafts and translations without a published original cannot create series pages.

Pagefind indexes the series title on the series page. English search requires a localized title and at least one translated installment. Series navigation stays out of the article’s search text and disappears in focus mode.

## Bits

Each thread has a Japanese source in `src/content/bits/<slug>.md` and an optional English translation in `src/content/bits/en/<slug>.md`. Create the original with `pnpm new-bit <slug>`. Copy its UUID (`bitId`) to the translation and retain it across renames. The directory determines the language. If present, `lang` must match that directory.

Bits follow the post rules for drafts, fallback, publication order, tags and promotion disclosure. Use a standalone `<!-- thread -->` between parts in each language. The Markdown processor groups each part before sectioning headings. It exposes the part count as `remarkPluginFrontmatter.threadCount` and takes the excerpt from the first part only.

The **Bits** link on the post list opens `/bits/` (あたらしいインターネッツ) or `/en/bits/` (Bits). Both lists show publication times in Japan Standard Time. The language switch keeps filters, sort order and page number. The regular post archive remains separate.

The Japanese original's `pinned` flag applies to the whole thread in both languages. With **Newest first**, the list filters by tag, places pinned threads above the others in descending publication order, then splits the results into pages. **Oldest first** and **Most reactions** ignore pins when sorting. Both languages use the same D1 reaction counts. **Most reactions** ranks only Bits and falls back to newest first if the API is unavailable.

Each language’s home page links to up to three of the most recently published Bits, regardless of pins. An untranslated Bit links to its English fallback with a “Japanese only” label. These links stay out of Pagefind and require no reaction requests.

Each thread has one permalink and one feed item per published language. RSS renders all parts with horizontal rules at the boundaries identified by the Markdown processor. Pagefind indexes the title and full body of each published detail page. List cards, controls and untranslated English pages stay out of search. An English fallback displays the Japanese original and uses its canonical URL, share links and [social image](site-assets.md#article-cards).

On both the list and detail pages, [Share](../src/components/bits/bit-share.ts) opens the device’s share sheet with the Bit’s title and canonical URL. If sharing is unavailable or fails, the button changes to **Copy URL**. Cancelling the share sheet keeps **Share** available. If the browser blocks clipboard access, readers can copy the selected URL manually.

## Other pages

- About and Privacy use `src/content/spec/` and `src/content/spec/en/`. About also uses the localized descriptions in `src/data/`. Keep the author’s identity and links consistent.
- Playlists uses `src/i18n/playlists.ts` for labels and instructions. The English page uses Apple Music’s English names from the Japanese storefront and Global Links. See [the playlist notes](playlists.md) for ranking and fallback behavior.
- Keep locale-specific error pages out of the sitemap. The build copies the English 404 to `dist/en/404.html` for Workers Static Assets.
- See [the navbar notes](navbar.md) for language switching, Swup and search.
