# AGENTS.md

necofuryai.dev is a bilingual Astro blog on Cloudflare Workers Static Assets. The [Bits API](worker/index.ts) stores reactions in D1. See [README.md](README.md) for licenses and Fuwari credits.

## Non-negotiable guardrails

- **Commissioned artwork.** The banner (`siteConfig.banner`) and avatar (`profileConfig.avatar`) by こでびる are outside the repository licenses. Their terms forbid input to generative AI.
  - Never read, screenshot, attach, upload or pass originals or derivatives to any subagent, tool or service. This includes `.site-assets/`, `src/assets/images/witch-banner.webp`, `src/assets/images/witch-avatar.webp`, `public/og/`, `public/favicon/`, `dist/_astro/witch-*`, `dist/og/`, `dist/favicon/`, `node_modules/.astro/assets/witch-*`, crops, Playwright artifacts and pages rendered with the artwork.
  - Explicitly set `SITE_ASSETS_SOURCE=placeholder` when preparing assets or building the site. Never set it to `local` or `r2`. [Asset preparation](scripts/site-assets.mjs) reads existing outputs before replacing them. If they may contain commissioned artwork, use an isolated copy without originals or generated assets.
  - Before `pnpm preview`, `pnpm dev:worker`, `pnpm test:ui` or any browser inspection, run `SITE_ASSETS_SOURCE=placeholder pnpm build` yourself in the same session. Use only that build and a server you start yourself.
  - For real artwork, check only metadata, hashes and dimensions. Ask the user to inspect it visually.
- **Live `.env*` and `.dev.vars*` files.** Require user authorization for each file and purpose, including indirect access.
  - Astro/Vite (`dev`, `start`, `check`, `type-check`, `build`, `preview`, `test:ui`) loads `.env*` files when present. In that case, skip the Astro/Vite commands unless authorized.
  - `pnpm fetch-playlists` loads `.env` if present. For a requested refresh, run `node scripts/fetch-playlists.mjs` directly only if the Apple Music credentials are already exported and the user has explicitly authorized their use for that refresh.
  - The [local launcher](scripts/local-worker.mjs) for `check:worker`, `test:worker` and `dev:worker` isolates Wrangler with an empty env file and local bindings. Direct Wrangler commands can load live files.
- **Production.** Deploy only through Workers Builds. Never run `wrangler deploy` on a local build, which would ship placeholders. Never use production D1 for local development or previews.
- **Playlist PRs.** Approve refresh workflows only on explicit request. Never close or reopen the PR.
- **Dependabot PRs.** Never repair or push a lockfile manually on the bot's branch. Extra manual commits stop rebases. Post `@dependabot recreate` as a human user only with explicit authorization.

## Commands

Use Node.js `>=22.23.4` and the pnpm version pinned by `packageManager` in [package.json](package.json). `pmOnFail: ignore` keeps the lockfile readable by GitHub but disables automatic version switching.

- Create drafts with `pnpm new-post <slug>` or `pnpm new-bit <slug>`. Authors can preview drafts with `pnpm dev`. Agents must limit browser inspection to the placeholder build, which excludes drafts.
- Run `pnpm check:markdown` on published content. Use `pnpm check:markdown --include-drafts` to validate drafts.
- Verify search with `SITE_ASSETS_SOURCE=placeholder pnpm build && pnpm preview`. Pagefind indexes `dist/` only at build time.

## Pre-release checks

Before reporting local changes as complete or opening a PR, pass every check allowed by the [guardrails](#non-negotiable-guardrails). Report results and explain skips. Inspection-only requests do not require this suite.

| Scope | Commands |
| --- | --- |
| Unit tests and CI scripts | `pnpm test:unit`, `node --import ./scripts/ci/guard-generated-modules.mjs --test scripts/ci/*.test.mjs` |
| Worker types and isolated D1 tests (no site build) | `pnpm check:worker`, `pnpm test:worker` |
| Code quality | `node scripts/ci/check-suppression-config.mjs`, `node scripts/ci/check-suppressions.mjs`, `pnpm exec biome ci . --error-on-warnings` (avoid `pnpm lint`, which rewrites files) |
| Astro/Vite, in order | `pnpm check`, `pnpm type-check`, `SITE_ASSETS_SOURCE=placeholder pnpm build`, `pnpm test:ui` |

[CI](.github/workflows/build.yml) runs the seven pnpm scripts above through `node scripts/ci/run-checked-tool.mjs pnpm <script>` to check generated modules in Node.js processes. Use the same launcher to reproduce a failure, e.g. `SITE_ASSETS_SOURCE=placeholder node scripts/ci/run-checked-tool.mjs pnpm build`. CI also checks for `dist/pagefind/pagefind.js` and runs `pnpm peers check --lockfile-only` on copies of `package.json`, `pnpm-lock.yaml` and `pnpm-workspace.yaml`.

For workflow changes, run `command -v shellcheck && actionlint` from the repository root. The required [quality check](.github/workflows/biome.yml) fails if ShellCheck is missing and lints all workflows on every PR to `main`. Update the Linux amd64 release checksum together with the actionlint version.

### UI tests

- Cover new routes in both languages in [routes.ts](tests/ui/routes.ts) via `cases` (`japanesePages` for paired pages). Test errors and non-HTML routes separately.
- Preserve coverage. Assert on the DOM, geometry, files and responses. For layout changes, inspect desktop, mobile and dark mode and add semantic assertions. No saved screenshots needed. No pixel diffs or committed baseline images.
- Playwright starts `pnpm preview` for Chromium (`desktop`) and WebKit (`webkit`). Use `--project=desktop`, `--project=webkit` or `--grep <pattern>` for diagnosis. Keep raw HTTP checks in [discovery.spec.ts](tests/ui/discovery.spec.ts), which runs once in `desktop`.
- Both projects cover basic playlist playback. Use `@playlist-chromium` for extra Chromium flows and `@playlist-detail` for on-demand tests. After playlist changes, run `PLAYLIST_TESTS=full pnpm test:ui --grep playlist` for all scenarios in both browsers.

## Commit messages and pull requests

- Use English Conventional Commits for commit subjects and PR titles. Use `<type>: <description>` with `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf` or `ci`. Optional scopes use lowercase kebab-case, e.g. `fix(navbar): close the search panel on navigation`.
- Write PR bodies in Japanese. Follow the [PR template](.github/pull_request_template.md) for rationale and check results.
- PRs must be up to date with `main` and pass `CI OK`, `quality`, `Dependency Review` and `Dependabot Auto-merge Policy`. Branch protection also applies to administrators.
- **Use separate tool calls for CI verification and merging**, even when scripting. For an authorized merge, confirm all required checks passed for the current PR head SHA in a read-only call. Then merge in a new call with that SHA as the expected head. If the head changes, verify CI again.
- `Build and Check` and `Code quality` run on PRs only. [Production smoke](.github/workflows/production-smoke.yml) checks status and content type via `HEAD` after Workers Builds succeeds for the current `main`. It also supports manual runs on deployed `main`.
- Report a production smoke pass only after verifying that the `Check public routes` step succeeded for the deployed `main` SHA. A superseded run can finish successfully with that step skipped.

## Publishing rules

### Content and languages

- Read [docs/languages.md](docs/languages.md) before translating or changing language rules. English translations are optional. Keep the original's relative path under `src/content/posts/en/` or `src/content/bits/en/`. Start translations with `lang: en` and `draft: true`.
- If a post declares a custom `slug`, prefix it with `en/` in the translation. Bits must omit the `slug` field in both languages.
- Exclude drafts from production. Use the original's publication date, tags and post category. Leave `prevTitle`, `prevSlug`, `nextTitle` and `nextSlug` to [getSortedPosts()](src/utils/content-utils.ts).
- Each Bit is one thread. Preserve its `bitId` across renames and translations. Separate nonempty parts with a standalone `<!-- thread -->`.
- Preserve Japanese URLs. English routes in `src/pages/en/` reuse the same templates. Pass `getLocale(Astro.url)` to `i18n()` and Svelte islands. Use `localizedPath()` and trailing slashes for internal page links. Leave asset URLs unchanged.
- Link “Suggest an edit on GitHub” to the displayed manuscript's source file at `/blob/main/<path>` in the repository. English fallback pages use Japanese canonical and share URLs. Exclude them from English search, RSS and the sitemap.
- Keep `force_language: "ja"` in `pagefind.yml` and filter search by the `language` on `main`.

### Markdown and RSS

- Keep `markdown.processor` on `unified()` in `astro.config.mjs` for custom remark/rehype plugins. Use standalone `::github{repo="owner/repo"}` cards. An unclosed `:::github` swallows subsequent blocks. See [docs/diagrams.md](docs/diagrams.md) for interactive diagrams.
- RSS uses `markdown-it` and `sanitize-html` in [rss-content.mjs](src/utils/rss-content.mjs) and [rss.xml.ts](src/pages/rss.xml.ts). Match the site's directives, admonitions, thread boundaries, `promotion: true` disclosures and `rel="sponsored nofollow noopener"` for `SPONSORED_LINK_DOMAINS`.
- Include all published posts and Bits in each language's feed, one item per thread. The sitemap filter reads English feed permalinks. Update it if feed coverage changes.
- For feed changes, validate `dist/rss.xml` and `dist/en/rss.xml` as XML. Check promotion disclosure in `tests/unit/rss-content.test.mjs` and in generated feeds containing promoted entries.

### Bits and D1

- Follow [docs/bits-reactions.md](docs/bits-reactions.md) for reactions, ranking, bindings and migrations. Route `/api/bits` and `/api/bits/*` to the Worker first. Keep other routes asset-first.
- Only published originals belong in the [catalog](src/pages/api/bits/catalog.json.ts). Both languages share reactions for the entire thread. With an empty catalog, `HEAD /api/bits/ranking` skips D1.
- Playwright uses fixtures on the static preview. To test cookies and local D1 with a published Japanese Bit, enable the UI at build time with `SITE_ASSETS_SOURCE=placeholder PUBLIC_BITS_REACTIONS=true pnpm build`, then run `pnpm dev:worker`.

## Task-specific references

### Banner and avatar

- Keep images and covers under `src/`. Root-relative paths bypass WebP and `srcset`.
- Keep only the gitignored `witch-banner.webp` and `witch-avatar.webp` in `src/assets/images/`. `ImageWrapper` can publish every raster under `src/`.
- Preserve the contractual text credit in the footer and `profileConfig.credit`. Link only the artist's name to their X profile, leaving the label outside the link.

Read [docs/site-assets.md](docs/site-assets.md) before replacing artwork, accessing the R2 bucket, its token or Workers Builds secrets, or editing the following.

- `scripts/prepare-site-assets.mjs`, `scripts/site-assets.mjs` (including `og.crop`), `scripts/check-published-assets.mjs`, `ImageWrapper`, favicons or [social cards](docs/site-assets.md#article-cards)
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
- Edit `.github/dependabot.yml`, `.github/workflows/{autofix,dependabot-automerge,dependabot-advisory-review,advisory-canary-fixture,dependency-review}.yml`, `scripts/ci/autofix.mjs`, `scripts/ci/evaluate-automerge-policy.mjs` or `.github/claude/advisory-permissions.json`.

### Vendored Cloudflare skills

Before editing a vendored file in `.claude/skills/` or when `pnpm diff-skills` marks one `更新`, follow “Cloudflare の更新を取り込む手順” in [.claude/skills/README.md](.claude/skills/README.md). Record changes under “このリポジトリでの変更点” for manual review.

## Frontend and tooling

### Swup and analytics

- Use Swup for same-language visits, including About. Load a new document on language changes. Swup replaces only `main` and `#toc`, leaving the navbar, sidebar and mobile footer in place.
- Make scripts safe to rerun. `reloadScripts` re-executes page scripts, including those inlined only at build time (import-free, under 4 KiB). Guard document listeners with `data-*-ready` on `document.documentElement` as in `src/components/misc/Markdown.astro`. Swup dispatches `swup:enable` dynamically.
- Emit GA4 only in production with `PUBLIC_GA_MEASUREMENT_ID`. Keep `data-swup-ignore-script` in `Layout.astro` and GA4 history tracking off. The first `page_view` is automatic. Send it manually on `astro:page-load` for Swup visits.
- [Related posts](docs/post-discovery.md) use manuscript metadata. View counts and popular posts use a build-time GA4 report only on Workers Builds for `main`. Local and PR builds need no GA4 credentials.
- For tracker changes, update both `src/content/spec/privacy.md` and `src/content/spec/en/privacy.md`.

### Svelte configuration

Use Svelte only for interactive islands. In `astro.config.mjs`, keep `configFile: false` and `dynamicCompileOptions` directly in `svelte()`. Nesting under `vitePlugin` disables runes enforcement. Do not add `svelte.config.js`. Use `preprocess: [vitePreprocess()]` only for styles with a `lang` attribute.

### Icons

- Use `astro-icon` in Astro. `icon({ include })` restricts only the named icon sets.
- Pass build-time data from `resolveIconData()` (`src/utils/icon-data.mjs`) to `@iconify/svelte` islands. Keep resolution outside client code. Never pass icon names or spread props on `Icon`.
- Neither renderer emits `.iconify` or `.iconify--*`. Never use these selectors in CSS or tests.

### Tailwind CSS 4

Variants like `lg:` require utilities or `@utility`. Utilities outrank `@layer components` regardless of specificity. Use unlayered CSS and explicit `@media` for compound selectors that override utilities or depend on breakpoints (see `lg:is-home` in `Layout.astro`).

### Warnings and suppression comments

- `pnpm check` fails on Astro warnings and errors. Keep Pagefind at `--quiet` and the Worker test server at `--log-level warn` so warnings remain visible.
- The [configuration check](scripts/ci/check-suppression-config.mjs) rejects actionlint exclusions, disabled ShellCheck integration, pnpm peer and deprecation exceptions, and Dependency Review's `warn-only: true`. Use statically verifiable warning controls, including in `container.env`. The checker parses source without executing it.
- Keep warning checks in the steps that consume the settings. Node checks its startup flags and environment. The [tool launcher](scripts/ci/run-checked-tool.mjs) checks actionlint and Pagefind arguments and reads their config files directly, including generated and Git-ignored files. Keep the pre-install check free of package imports and never print environment values.
- Keep `vite.logLevel: "info"` explicit so vite-plugin-svelte shows compiler warnings in development and builds. The [integration](scripts/ci/vite-warning-guard.mjs) checks the Astro config, each resolved Vite build environment, Rolldown inputs and Svelte compiler options. Keep warning handlers verifiable and forward every warning. Never invoke a callback just to test its behavior.
- The static check follows skipped branches, local imports, executable strings, generated scripts and writes to `GITHUB_ENV`. Only analyze source as data. Keep branch, call and module limits bounded.
- The [Node preload](scripts/ci/guard-generated-modules.mjs) checks loaded project modules and JavaScript data URLs. Keep it scoped to checked commands. Review code outside the project, runtime-only evaluation and children that replace their environment separately. Never log generated code or arguments.
- Fix diagnostics in source and test code. The required `quality` check rejects `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, `svelte-ignore` and `biome-ignore` comments, including Biome file and range suppressions. It allows `@ts-check`, Markdown examples and string literals.
- The same check rejects `# shellcheck disable=...` in `.sh` and `.bash` files and in `bash` and `sh` workflow steps. Other ShellCheck directives and literal heredoc text are allowed.

### Biome

- Anchor `files.includes` in `biome.json` to the repo root. Leading `**/` can match the worktree path and exclude everything. Use `!!` for build, checkout and scratch directories to skip nested configs. Keep `!` for generated `.astro` types.
- Leave Markdown and YAML formatters off unless excluding `.claude/skills/`, `pnpm-lock.yaml` and post frontmatter. Biome adds a blank line after the opening `---`.
