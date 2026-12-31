# Dependencies: overrides, audits, and Dependabot failure modes

This is the detailed reference for the dependency settings in `pnpm-workspace.yaml` (`overrides`, `audit.ignore`) and `package.json` (`engines.node`), and for the ways Dependabot fails on this repository, moved out of `AGENTS.md`.

## Node.js floor (`engines.node`)

Node.js 22.23.4 or later is required, and `engines.node` records that floor. Since astro 7.4.2, `node_modules/astro/bin/astro.mjs` hard-codes `>=22.23.4` (`>=22.22.0` only on StackBlitz), checks Node 23 and earlier against it, and exits with an error below 22.23.4; on Node 24 and later it skips the check. That constant is the floor the CLI enforces, so compare it after each astro update. `@astrojs/prism`, `@astrojs/svelte`, and `@astrojs/telemetry` declare the same 22.23.4 without checking it at run time, and no dependency declares a higher minimum. pnpm 12.9.1 neither warns about nor rejects an `engines` mismatch by default, whether in this repository's field or a dependency's; only `engineStrict` makes it fail, on both alike. Raise `engines.node` together with the astro update that raises the CLI floor.

## Overrides

The `overrides` entries in `pnpm-workspace.yaml` pin transitive dependencies to address vulnerabilities and keep Dependabot alerts at zero. Do not remove them until patched versions have propagated through the upstream dependency graph. pnpm applies overrides to peer ranges too: `postcss@<8.5.23` makes the lockfile record `postcss: ^8.5.23` as the peer range of `postcss-nested`, which declares `^8.2.14`. Remove such a pin before moving to another major of the pinned package, which the rewritten peer ranges would not accept.

The `@swup/plugin@<4` override prunes a dependency path rather than pinning a patched version. `@swup/parallel-plugin` and `@swup/route-name-plugin` still declare `@swup/plugin@^3.0.0`, and version 3 lists its build toolchain (microbundle, prettier, and shelljs) as runtime dependencies, so forcing version 4 keeps that toolchain out of the tree.

The `katex@<0.18.2` override also forces a version outside the consumers' declared range. `rehype-katex` and `micromark-extension-math`, which `remark-math` pulls in, still declare `katex@^0.16.0`, and no 0.16 release contains the fix for GHSA-238p-pmpm-9mq7. The override moves them to the same 0.19 line as the direct `katex` dependency, which supplies `katex/dist/katex.css`, so the HTML rendered at build time and the stylesheet come from one version. KaTeX 0.18 renamed layout classes such as `base` and `strut` to `katex-base` and `katex-strut`, so 0.16 markup does not match the 0.18 stylesheet. Remove the override once both consumers accept a patched version.

The `postcss-selector-parser@<7.1.8` override likewise forces a version outside a consumer's declared range, across a major version. `@tailwindcss/typography` pins `postcss-selector-parser@6.0.10` exactly, but 7.1.6 fixes GHSA-rj75-hqrm-r3gf and [7.1.8](https://github.com/advisories/GHSA-67xj-gfww-g738) fixes a subsequent CPU exhaustion issue. The other consumer, `postcss-nested@7`, which `@expressive-code/core` pulls in, declares `^7.0.0`, so for it the entry is only a lower-bound pin. Both consumers run only at build time on the site's own CSS, and the override leaves `dist` byte-identical. Verify any change to this override the same way: build before and after with `.astro`, `node_modules/.astro`, and `node_modules/.vite` removed, and compare `dist`. Once `@tailwindcss/typography` declares a 7.x range, the entry becomes an ordinary lower-bound pin.

`svgo@4.1.0` requires `css-what@^7.0.0`, while `css-select@7` accepts `^8.0.0`. The `css-what@>=2.0.0 <8.1.0` override keeps both on the 8.x line starting with [8.1.0](https://github.com/fb55/css-what/releases/tag/v8.1.0), which fixes GHSA-2xp8-p559-r942, GHSA-9j36-46c5-8qff, and GHSA-4x64-245j-54h4. `css-what` 8 ships only ES modules. Both Astro and `@iconify/tools` (via `astro-icon`) import SVGO as an ES module at build time. Remove the override once both consumers resolve to a patched version without it. Check with `pnpm why css-what` and compare the generated SVG markup before and after the change.

SVGO 4.1.0 requests `css-select@^6.0.0`, which requires `domutils@^3.2.2`. The [six security fixes](https://github.com/fb55/domutils/releases/tag/v4.1.0) start at 4.1.0. Forcing domutils 4 under css-select 6 would break its default adapter, which expects domutils to export `isTag`. The SVGO override selects [css-select 7](https://github.com/fb55/css-select/releases/tag/v7.0.0), which imports `isTag` from domhandler and accepts domutils 4. Remove that override once SVGO accepts css-select 7 or later. Check SVG optimization with child and sibling selectors and compare the generated site. The domutils floor also covers `htmlparser2` via `sanitize-html`.

Keep `hast-util-raw` and `hast-util-from-html` on releases that accept parse5 8. The parse5 override sets the [8.1.1 security floor](https://github.com/advisories/GHSA-wp8c-jm64-5g84) within that major. If `pnpm why parse5` shows 7.x again, update its consumer first. The Markdown test covers raw HTML and KaTeX together.

`miniflare@5.20261217.1` pins `ws@8.23.1`. The override raises it to [8.23.4](https://github.com/websockets/ws/releases/tag/8.23.4) to cover the WebSocket denial-of-service fixes. Remove the override once `pnpm why ws` resolves a patched version without it. Check bundled copies separately after upgrades. Vite 8.4.6 bundles ws 8.23.4, but Wrangler 4.177.0 still bundles ws 8.23.1 in `wrangler-dist/cli.js`. Neither copy is controlled by the override or listed by `pnpm why ws`.

pnpm matches an override key that carries a version selector, such as `"fast-uri@>=3.0.0 <X": "^X"`, against the range each consumer declares (a semver intersection test), never against the installed version, so the key keeps matching `ajv@8.20.0`'s `fast-uri@^3.0.1` after X is installed. What keeps the pin from moving is the lockfile: the locked X already satisfies the target `^X`, and pnpm re-resolves an override only when its entry changes. When a later advisory widens its affected range, raise the target, and the selector with it so the key still documents the advisory's range: the changed target is what makes `pnpm install` re-resolve the dependency and exclude the old version. The consumers keep declaring permissive ranges — `ajv@8.20.0` still accepts `fast-uri@^3.0.1` — so these direct pins stay necessary even after the consumers are updated.

## Fixing a transitive alert by hand

Dependabot often cannot fix an alert on such a transitive dependency. pnpm 12 refuses its version-pinned `pnpm update <package>@<version> --lockfile-only` for a package that is not a direct dependency, and Dependabot then retries without a version. Security updates do not use the `cooldown` in `.github/dependabot.yml`, but the two phases of the run resolve that retry differently. The update check passes no release-age setting, so pnpm's own `minimumReleaseAge` default (1440 minutes since pnpm 11, non-strict) applies and can hold back a release published within the last day, while the file update passes `--config.minimum-release-age=0` and takes the newest release. When the two disagree, the run fails, with `dependency_file_not_resolvable` when the check settled on an older fixed release.

Fix such an alert by hand. Run `pnpm update <package> --lockfile-only --config.minimum-release-age=4320` without a version, which moves the pin within the consumers' ranges to the newest release at least three days old. The three days are this repository's own margin, the same length as the patch cooldown for version updates; Dependabot applies no such delay to security updates. If every fixed release is younger than that, `pnpm update` keeps the pin on a vulnerable release, and once the override requires a fixed release, the `pnpm install` below fails resolution, because an explicit value makes pnpm strict and no release in the overridden range is old enough; wait or lower the value. Then raise the matching override, or add one in the same shape when the package has none, run `pnpm install` with the same `--config.minimum-release-age` so the re-resolution keeps that release and the lockfile records the override, and confirm that `pnpm audit` exits 0 and reports nothing beyond the entries in `audit.ignore`.

## `audit.ignore`

The project has no `audit.ignore` entries. The last exception became unnecessary when [`@sveltejs/vite-plugin-svelte` 7.3.3](https://github.com/sveltejs/vite-plugin-svelte/releases/tag/@sveltejs%2Fvite-plugin-svelte@7.3.3) dropped its dependency on `deepmerge`.

Remove an exception when the advisory is withdrawn or `pnpm-lock.yaml` no longer contains an affected version. Run `pnpm audit` after removing it. pnpm 12.9.1 does not warn about stale entries, and `pnpm audit --fix` prunes them only with `audit.ignorePrune: true` (off by default).

Edit `audit.ignore` by hand. In pnpm 12.9.1, `pnpm audit --ignore` rewrites the `ignore:` block and drops comments inside it. Keep the reason for any exception and the conditions for removing it above the `audit:` key.

## Removing an optional peer of Vite

Once pnpm has resolved one of Vite's optional peers, such as `sass`, `stylus`, or `terser`, the lockfile keeps it after nothing depends on it. `pnpm install`, `pnpm update`, `pnpm dedupe`, `--fix-lockfile`, and `"-"` removal overrides all leave it installed. To drop one, delete both `pnpm-lock.yaml` and `node_modules` before running `pnpm install`, because pnpm otherwise reuses `node_modules/.pnpm/lock.yaml`, and confirm with `pnpm why <package>` that it is gone.

## `ERR_PNPM_BROKEN_LOCKFILE` on Dependabot PRs

If every CI job on a Dependabot PR fails with `ERR_PNPM_BROKEN_LOCKFILE` and a duplicated mapping key, the cause is the GitHub test merge rather than the PR itself. An older PR and `main` have both added the same transitive dependency to the lockfile, and the textual merge produces the duplicate key. Confirm that the lockfile at the PR head is valid by using `git show origin/<branch>:pnpm-lock.yaml` and searching for the affected key. If the user explicitly authorizes the external comment, post `@dependabot recreate` as a human user. Do not repair and push the lockfile manually: after an extra commit is pushed, Dependabot stops automatically rebasing that PR. Commands from a bot identity backed by `GITHUB_TOKEN` are rejected, so this operation cannot be automated that way.

## `@playwright/test` Dependabot PRs

A Dependabot PR that bumps `@playwright/test` fails CI on its own. The UI smoke job runs inside the digest-pinned `mcr.microsoft.com/playwright` image in `.github/workflows/build.yml`, whose tag must match the package version, and Dependabot cannot update a workflow's `container.image`. `tests/unit/playwright-container-image.test.mjs` fails on that mismatch even when the Playwright browser revision (`/ms-playwright/chromium_headless_shell-<rev>`) is unchanged and UI smoke still passes. `@playwright/test` is therefore excluded from `catch-all-minor-patch` in `.github/dependabot.yml` and denylisted in `scripts/ci/evaluate-automerge-policy.mjs`.

Take each such update through a replacement PR rather than pushing onto Dependabot's branch:

1. Branch from `main` and cherry-pick Dependabot's commit (preserving `dependabot[bot]` as author).
2. Query MCR's manifest API for the new tag's `Docker-Content-Digest`. First run the same command against the current tag and confirm the digest matches `build.yml` (an incorrect `Accept` header returns a different digest):

```sh
curl -sI \
  -H "Accept: application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.index.v1+json" \
  "https://mcr.microsoft.com/v2/playwright/manifests/<tag>" | grep -i docker-content-digest
```

3. Update `container.image` in `.github/workflows/build.yml` to the matching `v<version>-noble@sha256:<digest>` in a `ci:` commit, and verify locally with `pnpm test:unit`.
4. Open a replacement PR pointing to the Dependabot PR (title convention: `fix: move @playwright/test to <version> together with its container image`). Wait for all four required checks (`CI OK`, `quality`, `Dependency Review`, `Dependabot Auto-merge Policy`) and merge manually. Because the advisory workflow runs only on `dependabot[bot]` PRs, read any release-note review on the original Dependabot PR.
5. After merging, comment on the original Dependabot PR noting the replacement and let Dependabot auto-close it by default (closing it manually is also fine while `main` stays at or above that version; never post `@dependabot ignore this major version` or `@dependabot ignore this minor version`).

## Automatic formatting on pull requests

[autofix.ci](../.github/workflows/autofix.yml) is optional and runs only on pull requests to `main` from this repository. The required `quality` check runs `biome ci` independently. The [formatter](../scripts/ci/autofix.mjs) selects files before installing dependencies.

- When the PR author and event sender are both users, format only JavaScript and TypeScript files added or modified since the merge base. Exclude Dependabot and playlist refresh branches.
- When both are `dependabot[bot]` on a `dependabot/npm_and_yarn/` branch, compare the exact `@biomejs/biome` devDependency in the root `package.json` at the merge base and PR head. A version increase can change the formatting of untouched code, so format all eligible tracked JS and TS files. This also covers grouped updates. Skip the PR if it changes anything outside `package.json` and `pnpm-lock.yaml` or does not upgrade Biome.

The sender check prevents a fix by `autofix-ci[bot]` from starting another fix. On Dependabot PRs the fix commit includes [`[dependabot skip]`](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/manage-your-dependency-security/manage-dependabot-prs#allowing-dependabot-to-rebase-and-force-push-over-extra-commits) so Dependabot can overwrite it on rebase. The next Dependabot push can regenerate the fix. A PR with a source fix falls outside the manifest-only auto-merge policy. Review it and merge manually once the required checks pass.

Both paths use the locked Biome formatter and skip content, assets, playlist snapshots and hidden paths. Do not add a build, dependency updates or lint fixes to this job. The [action](https://github.com/autofix-ci/action/blob/c5b2d67aa2274e7b5a18224e8171550871fc7e4a/index.ts) stages the entire working tree and shares the full contents of changed files with the service. The script checks for a clean checkout before formatting and rejects any extra changes before upload.

To enable it, install the [GitHub App](https://github.com/apps/autofix-ci/installations/new) for this repository only, allow `autofix-ci/action@*` in the repository's Actions settings and keep full SHA pinning enabled. No repository secret is needed. A run that starts a fix reports failure on the old commit. Check the new commit and its required checks. To stop automatic commits, disable the workflow and revoke the app's access to this repository.

## Automation and advisory CI workflows

Follow these invariants when editing `.github/dependabot.yml`, `.github/workflows/{dependabot-automerge,dependabot-advisory-review,advisory-canary-fixture,dependency-review}.yml`, or `.github/claude/advisory-permissions.json`:

- **Action SHA pinning and allowlist:** Pin every GitHub Action to a full 40-character commit SHA with a `# vX.Y.Z` tag comment (enforced by repository settings and an explicit Actions allowlist; introducing a new Action or transitive composite-Action dependency requires updating the repository allowlist in the same change). Do not set `target-branch` in `.github/dependabot.yml` (setting it disables the ecosystem configuration for security updates).
- **Auto-merge (`dependabot-automerge.yml`, `scripts/ci/evaluate-automerge-policy.mjs`):** Keep `dependabot/fetch-metadata` and policy evaluation isolated in the read-only `metadata` job (checking out `main`, never PR head); write-token jobs (`clear`, `enable`) must not run checkout, PR code, or third-party Actions. Auto-merge accepts stable (`>=1.0.0`, non-prerelease) npm updates touching only `package.json` and `pnpm-lock.yaml` with no maintainer changes: all `patch` updates and `direct:development` `minor` updates (every dependency in a group PR must pass; `@playwright/test` is denylisted). `Dependabot Auto-merge Policy` is a required check on `main` and passes through on non-Dependabot PRs.
- **Claude advisory (`dependabot-advisory-review.yml`, `advisory-canary-fixture.yml`, `.github/claude/advisory-permissions.json`):** Keep the workflow non-blocking (`continue-on-error: true`, not a required check) and preserve the four-job trust boundary (`preflight` -> `sanitize` -> `analyze` on trusted `main` with read-only token and `CLAUDE_CODE_OAUTH_TOKEN` -> `comment` with `pull-requests: write` via `scripts/ci/render-advisory-comment.mjs`). Do not add `--bare` (incompatible with OAuth token) and keep `display_report: false` (model/cost telemetry is written to the step summary by `scripts/ci/summarize-advisory-execution.mjs` without leaking body text). Keep the `anthropics/claude-code-action` SHA, `claude_args`, and `--json-schema` identical across `dependabot-advisory-review.yml` and `advisory-canary-fixture.yml`, and compatible with `render-advisory-comment.mjs` (pinned by `scripts/ci/advisory-workflow-config.test.mjs` and `tests/unit/advisory-*-workflow.test.mjs`).
