# AGENTS.md

necofuryai.dev is a bilingual Astro blog on Cloudflare Workers Static Assets. See [README.md](README.md) for licenses and Fuwari credits.

## Non-negotiable guardrails

- **Commissioned artwork.** The banner (`siteConfig.banner`) and avatar (`profileConfig.avatar`) by こでびる are outside the repository licenses. Their terms forbid input to generative AI.
  - Never read, screenshot, attach, upload or pass originals or derivatives to any subagent, tool or service. This includes `src/assets/images/witch-banner.webp` and `witch-avatar.webp`, `public/og/`, `public/favicon/`, `dist/_astro/witch-*`, `dist/og/`, `dist/favicon/`, `node_modules/.astro/assets/witch-*`, crops, Playwright artifacts and pages rendered with the artwork.
  - Never set `SITE_ASSETS_SOURCE` to `local` or `r2`. Before `pnpm preview`, `pnpm test:ui` or any browser inspection, run `pnpm build` yourself with placeholders (the default) in the same session. Use only that build and a server you start yourself.
  - For real artwork, check only file metadata, hashes and dimensions. Ask the user to inspect it visually.
- **Live `.env*` files.** Astro/Vite (`dev`, `start`, `check`, `type-check`, `build`, `preview`, `test:ui`) and `pnpm fetch-playlists` load these files when present. Require user authorization for the exact file and purpose. Without it, run only non-Astro/Vite checks.
  - For a requested playlist refresh with credentials already exported, run `node scripts/fetch-playlists.mjs` directly to avoid loading `.env`.
- **Production.** Deploy only through Workers Builds. Never run `wrangler deploy` on a local build, which would ship placeholders.
- **Playlist PRs.** Approve refresh workflows only on explicit request. Never close or reopen the PR.
- **Dependabot PRs.** Never repair or push a lockfile manually on the bot's branch. Extra commits stop rebases. Post `@dependabot recreate` as a human user only with explicit authorization.

## Commands

- Use Node.js `>=22.23.4` and the pnpm version pinned by `packageManager` in [package.json](package.json). `pmOnFail: ignore` keeps the lockfile readable by GitHub but disables automatic version switching.
- `pnpm dev` serves drafts. `pnpm new-post <slug>` creates a draft in `src/content/posts/`.
- Verify search with `pnpm build && pnpm preview`. Pagefind indexes `dist/` only at build time.

## Pre-release checks

Before declaring work complete or opening a PR, pass every check allowed by the [guardrails](#non-negotiable-guardrails). Report command results and explain any skips.

| Checks | Commands |
| --- | --- |
| Without Astro/Vite | `pnpm test:unit`, `node --test scripts/ci/*.test.mjs`, `pnpm exec biome ci .` |
| With Astro/Vite | `pnpm check`, `pnpm type-check`, `pnpm build`, `pnpm test:ui` |

- Do not substitute `pnpm lint` for the Biome check. It rewrites files.
- CI runs `pnpm peers check --lockfile-only` on copies of `package.json`, `pnpm-lock.yaml` and `pnpm-workspace.yaml`.
- PRs must be up to date with `main` and pass `CI OK`, `quality`, `Dependency Review` and `Dependabot Auto-merge Policy`. Branch protection also applies to administrators.
- **Use separate tool calls for CI verification and merging**, even when scripting. Wait for a read-only call to confirm that CI passed for the current PR head SHA. Then merge in a new call with that SHA as the expected head. If the head changes, verify CI again.
- `Build and Check` and `Code quality` run on PRs only. After Workers Builds succeeds for the current `main`, [Production smoke](.github/workflows/production-smoke.yml) checks HTTP status and content type without downloading pages or artwork. It can also be run manually on `main` after a successful deployment. It is not a PR requirement.

### UI smoke tests

- In `tests/ui/routes.ts`, cover new routes in both languages via `cases` (`japanesePages` for paired routes). Test non-HTML and error routes separately.
- Preserve coverage. Assert against the DOM, geometry, served files and responses. No pixel diffs or committed baseline images.
- For layout changes, inspect desktop, mobile and dark mode and add semantic assertions for important behavior. No saved screenshots needed.
- Playwright starts `pnpm preview`. Run both projects with `pnpm test:ui`. Use `--project=desktop` (Chromium), `--project=webkit` (WebKit) or `--grep <pattern>` to narrow a diagnostic run. CI builds once and runs UI interactions and layout checks in both browsers. Keep checks of raw HTTP responses in `tests/ui/discovery.spec.ts`. They run once in the desktop project.
- Playlists smoke tests run in both browsers. Use `@playlist-chromium` for the extra Chromium flows and `@playlist-detail` for on-demand coverage. After playlist changes, run `PLAYLIST_TESTS=full pnpm test:ui --grep playlist` against the placeholder build to include both groups in both browsers.

### Feeds

For feed changes, validate `dist/rss.xml` and `dist/en/rss.xml` as XML. Verify promotion disclosure in `tests/unit/rss-content.test.mjs` and in `dist/rss.xml` when a published post has `promotion: true`.

## Commit messages and pull requests

Write commit subjects and PR titles in English using Conventional Commits. Write PR bodies in Japanese.

- Default to `<type>: <description>`. Use `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf` or `ci`.
- Scopes are optional and use lowercase kebab-case, e.g. `fix(navbar): close the search panel on navigation`.

## Task-specific references

### Banner and avatar

- Keep only the gitignored `witch-banner.webp` and `witch-avatar.webp` in `src/assets/images/`. `ImageWrapper` publishes every raster under `src/`.
- Preserve the contractual text credit in the footer and `profileConfig.credit`. Link only the artist's name to their X profile, leaving the label outside the link.

Read [docs/site-assets.md](docs/site-assets.md) before replacing artwork, accessing the R2 bucket, its token or Workers Builds secrets, or editing the following.

- `scripts/prepare-site-assets.mjs`, `scripts/site-assets.mjs` (including `og.crop`), `scripts/check-published-assets.mjs`, `ImageWrapper` or favicons
- `#banner-credit`, `#banner-wrapper`, `BANNER_HEIGHT`, `BANNER_HEIGHT_EXTEND`, `MAIN_PANEL_OVERLAPS_BANNER_HEIGHT`, `banner.position` or navbar height (`h-[4.5rem]`)

### Navbar

Read [docs/navbar.md](docs/navbar.md) before adding a nav link, lengthening the site title or editing `Navbar.astro`, `Search.svelte`, `PagefindLoader`, panel-closing handlers in `Layout.astro` or any float panel (`#nav-menu-panel`, `#search-panel`, `#display-setting`, `#light-dark-panel`).

### Playlists

Builds use committed `src/data/playlists/*.json`. Read [docs/playlists.md](docs/playlists.md) at the start of each year and before these tasks.

- Fetch playlists, edit `PLAYLISTS` or act on a refresh PR.
- Edit `.github/workflows/{refresh-playlists,monitor-playlist-refresh}.yml` or the preview player (`src/pages/playlists.astro`, `AppleMusicPreview.astro`, `AppleMusicTrackRow.astro`).

### Dependencies

Read [docs/dependencies.md](docs/dependencies.md) before any of these tasks.

- Update or remove packages, change `overrides` or `audit.ignore` in `pnpm-workspace.yaml`, or change `engines.node`. Raise the Node.js floor with the Astro update that raises its CLI minimum.
- Review or merge a Dependabot PR, handle a `@playwright/test` bump, fix a transitive alert manually or investigate `dependency_file_not_resolvable` or `ERR_PNPM_BROKEN_LOCKFILE`.
- Edit `.github/workflows/{dependabot-automerge,dependabot-advisory-review,advisory-canary-fixture,dependency-review}.yml` or `.github/claude/advisory-permissions.json`.

### Vendored Cloudflare skills

Before editing a vendored file in `.claude/skills/` or when `pnpm diff-skills` marks one `更新`, follow “Cloudflare の更新を取り込む手順” in [.claude/skills/README.md](.claude/skills/README.md). Record changes under “このリポジトリでの変更点” for manual review.

## Implementation rules

### Content and languages

- Exclude `draft: true` posts from production. Leave `prevTitle`, `prevSlug`, `nextTitle` and `nextSlug` to `getSortedPosts()` in `src/utils/content-utils.ts`.
- Keep images and covers under `src/`. Paths starting with `/` bypass WebP and `srcset`.
- Read [docs/languages.md](docs/languages.md) before adding translations or changing language rules. Pair `src/content/posts/<slug>.md` with `src/content/posts/en/<slug>.md`. The original controls order, tags and category. Only published translations get English RSS and sitemap entries.
- Preserve Japanese URLs. English routes in `src/pages/en/` reuse the same templates. Pass `getLocale(Astro.url)` to `i18n()` and Svelte islands. Use `localizedPath()` and trailing slashes for internal page links. Leave asset URLs unchanged.
- Keep `force_language: "ja"` in `pagefind.yml` and filter search results by the `language` on `main`.

### Markdown and RSS

- Keep `markdown.processor` on `unified()` in `astro.config.mjs` for the custom remark/rehype plugins. Write GitHub cards as `::github{repo="owner/repo"}`. An unclosed `:::github` container swallows subsequent blocks.
- RSS uses `markdown-it` and `sanitize-html` in `src/utils/rss-content.mjs` and `src/pages/rss.xml.ts`. Keep directives, admonitions, `promotion: true` disclosures and `rel="sponsored nofollow noopener"` for `SPONSORED_LINK_DOMAINS` in sync across both pipelines.

### Swup and analytics

- Use Swup for same-language visits, including About. Load a new document on language changes. Swup replaces only `main` and `#toc`, leaving the navbar, sidebar and mobile footer in place.
- Make scripts safe to rerun. `reloadScripts` re-executes page scripts, including those inlined only at build time (import-free, under 4 KiB). Guard document listeners with `data-*-ready` on `document.documentElement` as in `src/components/misc/Markdown.astro`. Swup dispatches `swup:enable` dynamically.
- Emit GA4 only in production with `PUBLIC_GA_MEASUREMENT_ID`. Keep `data-swup-ignore-script` in `Layout.astro` and GA4 history tracking off. The first `page_view` is automatic. Send it manually on `astro:page-load` for Swup visits.
- For tracker changes, update both `src/content/spec/privacy.md` and `src/content/spec/en/privacy.md`.

### Svelte configuration

Use Svelte only for interactive islands. In `astro.config.mjs`, keep `configFile: false` and `dynamicCompileOptions` directly in `svelte()`. Nesting under `vitePlugin` disables runes enforcement. Do not add `svelte.config.js`. Use `preprocess: [vitePreprocess()]` only for styles with a `lang` attribute.

### Icons

- Use `astro-icon` in Astro. `icon({ include })` restricts only the named icon sets.
- Pass build-time data from `resolveIconData()` (`src/utils/icon-data.mjs`) to `@iconify/svelte` islands. Keep resolution outside client code. Never pass icon names or spread props on `Icon`.
- Neither renderer emits `.iconify` or `.iconify--*`. Never use these selectors in CSS or tests.

### Tailwind CSS 4

Variants like `lg:` require utilities or `@utility`. Utilities outrank `@layer components` regardless of specificity. Use unlayered CSS and explicit `@media` for compound selectors that override utilities or depend on breakpoints (see `lg:is-home` in `Layout.astro`).

### Biome

- Anchor `files.includes` in `biome.json` to the repo root. Leading `**/` can match the worktree path and exclude everything. Use `!!` for build, checkout and scratch directories to skip nested configs. Keep `!` for generated `.astro` types.
- Leave Markdown and YAML formatters off unless excluding `.claude/skills/`, `pnpm-lock.yaml` and post frontmatter. Biome adds a blank line after the opening `---`.
