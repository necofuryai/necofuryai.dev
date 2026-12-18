# Playlist page (`/playlists/`): data and operations

This is the detailed reference for the Apple Music playlist page, its data refresh, and its refresh PRs, moved out of `AGENTS.md`.

## Implementation

The playlist page renders Apple Music playlists statically from build-time data. `src/pages/playlists.astro` uses the JSON filenames for the section anchors and shortcut labels. `AppleMusicPlaylist.astro` shows five tracks initially and groups the rest in a collapsible list.

Both languages use the Japanese storefront’s track IDs, order, artwork and audio previews. On `/en/playlists/`, `englishPlaylist()` applies Apple Music’s English track, artist and album names wherever available. It converts playlist and track destinations to [Apple Music Global Links](https://performance-partners.apple.com/linking) by changing the host to `geo.music.apple.com`. Keep the path and query intact, including the `i` parameter that selects a track on an album. Availability depends on the listener’s region.

`getThreeYearReplay()` in `src/utils/playlist-utils.ts` matches Apple Music track IDs across the three latest `replay-YYYY` files, excluding All Time. It preserves the latest year's order and displays each track's position in all three years, oldest first. The page omits this section if a year is missing, the data includes a placeholder, or no tracks match.

`AppleMusicTrackRow.astro` provides a 30-second preview button through `data-am-preview-url` in both lists. `AppleMusicPreview.astro` delegates clicks once per document (`data-am-preview-ready`) and shares one `<audio>` element. On first use it moves the floating player under `body` so the page transition's transform does not anchor it to the scrolling content. Collapsing a list keeps the preview playing. The player shows the actual media time and provides a stop button. Escape also stops playback from the playlist or player. The glow uses the row's artwork with a theme-color fallback, and stays still with reduced motion.

Swup replaces `main` while the body-level elements survive. On `swup:content:replace`, stop playback, release the media source, and remove the moved player. On the next visit, reuse the audio element and look up the new page's controls.

## Data and `pnpm fetch-playlists`

Playlist data is committed under `src/data/playlists/*.json`. The `pnpm fetch-playlists` command runs `scripts/fetch-playlists.mjs` to refresh it through the official Apple Music API endpoint `GET /v1/catalog/{storefront}/playlists/{id}`. The request uses a developer token and does not require user sign-in.

For each playlist, the script looks up the same [songs](https://developer.apple.com/documentation/applemusicapi/get-multiple-catalog-songs-by-id) and [music videos](https://developer.apple.com/documentation/applemusicapi/get-multiple-catalog-music-videos-by-id) by ID in batches of up to 100 with `l=en-US`. It stores only fields that differ in `track.en`. Missing matches keep their original names. If a request fails, the script keeps the previous JSON for that playlist.

The command requires Apple Developer Program credentials through the `APPLE_MUSIC_TEAM_ID`, `APPLE_MUSIC_KEY_ID`, and `APPLE_MUSIC_PRIVATE_KEY` environment variables; it may load them from `.env`. It creates a new ES256-signed developer token with a one-hour lifetime for each run and does not store or rotate a long-lived token.

`pnpm fetch-playlists` attempts to read `.env` when that file exists. Run it only when the user authorizes that exact file and purpose. If the user requests a refresh with credentials already exported but does not authorize `.env` access, run `node scripts/fetch-playlists.mjs` directly.

To keep builds deterministic, playlist fetching is not part of `pnpm build`. Refresh data manually or through `.github/workflows/refresh-playlists.yml`, which supports `workflow_dispatch` and runs every Monday because Replay updates on Sundays.

Scheduled runs pass `--weekly` and fetch only the two playlists that Apple updates: Replay All Time and the current year, marked with `weekly: true` in the `PLAYLISTS` array. If only `fetchedAt` changes, the script does not write the JSON and the workflow does not open a PR. Refresh every playlist through `scope=all` in `workflow_dispatch` or by running `pnpm fetch-playlists` manually.

A JSON file with `placeholder: true` contains placeholder data and causes the page to display a notice.

## Refresh PRs

Refresh PRs are created with the repository `GITHUB_TOKEN`, so their `pull_request` workflows wait for maintainer approval. When the user explicitly requests that approval, review Files changed, then use Merge status -> Awaiting approval -> Approve workflows to run; do not close and reopen the PR. When the PR is behind `main`, update it with `gh pr update-branch` instead of approving: the update is triggered by the user, so the required checks run without approval.

The workflow requests review from `necofuryai` when it creates a PR, but only best-effort: a failed request logs a `::warning` and the run still succeeds, so a refresh PR without a reviewer is not a defect. It refuses to create a duplicate while an earlier refresh PR is open. `.github/workflows/monitor-playlist-refresh.yml` records any refresh PR left open for more than 24 hours in a deduplicated Issue.

Data refresh PRs run the normal UI smoke tests. Track-list changes do not require image-file updates.

## Adding playlists and the new year

Add or reorder playlists in the script's `PLAYLISTS` array; the page renders `src/data/playlists/*.json` automatically in `order` sequence. The display follows a rolling window of Replay All Time, the current year, and the previous two years.

At the start of a new year, update the `PLAYLISTS` array and move the `weekly` marker to the new current-year playlist. Move the former current year into a historical slot, remove the oldest year from `PLAYLISTS`, and delete its retired `src/data/playlists/*.json` file manually (`scripts/fetch-playlists.mjs` never deletes removed years, while `src/pages/playlists.astro` globs all `*.json` files). Then run a full fetch (`pnpm fetch-playlists` or `scope=all` in `workflow_dispatch`) so `order` is rewritten across the remaining JSON files.
