# Apple Music playlists

The [playlist page](../src/pages/playlists.astro) renders `/playlists/` and `/en/playlists/` from the same committed [JSON files](../src/data/playlists/). The site build makes no Apple Music API calls. A visitor's browser loads artwork and audio previews directly from Apple.

## Data and localization

Each file implements [`PlaylistData`](../src/types/playlist.ts). The filename supplies the section ID and shortcut label. The page loads every `*.json` in the directory and sorts by `order`. The set of files determines which years appear. [Each playlist](../src/components/playlists/AppleMusicPlaylist.astro) shows the first five tracks and puts the rest in a collapsible list. A playlist marked `placeholder: true` displays a notice.

Each playlist cover has width candidates for the 96px and 160px layouts. Keep the `sizes` attribute in sync with the `sm` breakpoint. Track rows reuse the same 96px thumbnail for the preview player. Even collapsed tracks keep their titles and Apple Music links in the initial HTML so the native disclosure works without JavaScript.

Both languages share track IDs, ordering, artwork and previews from the Japanese storefront. On the English page, [`englishPlaylist()`](../src/utils/playlist-utils.ts) applies the optional `track.en` overrides for title, artist and album independently. Missing fields retain their original values. Playlist and track links use [Apple Music Global Links](https://performance-partners.apple.com/linking) on the English page. Only the host changes to `geo.music.apple.com`. The path and query, including the track-selecting `i` parameter, stay intact.

## Three-year Replay

[`getThreeYearReplay()`](../src/utils/playlist-utils.ts) selects the latest three `replay-YYYY` files. Replay All Time does not participate. The years must be consecutive, and each playlist must contain tracks and have no placeholder flag. An older year cannot fill a gap.

The function matches nonempty track IDs across all three years. For duplicate IDs in a year, the first occurrence determines the one-based rank. Matching tracks appear in the latest year's order, with ranks displayed from oldest to newest. If the inputs are ineligible or no tracks match, the page omits the section.

## Preview playback

[Track rows](../src/components/playlists/AppleMusicTrackRow.astro) expose a preview button only when a preview URL is available. The [player](../src/components/playlists/AppleMusicPreview.astro) uses [one playback controller](../src/components/playlists/preview-player.ts) and one audio element per document. Selecting a track starts its preview. Playback stops at the end of the clip. The progress bar uses the media duration when available and a 30-second display fallback while the duration is unknown.

The floating player moves under `body` to escape the transition transform on `main`. Collapsing a list keeps playback active. The stop button, a second activation of the same track, or Escape within the page content or player stops playback. The rotating disc and glow reuse the track thumbnail and stay still under reduced motion. A missing or unavailable cover falls back to a music note and theme colors.

The mute button is always available during playback. Wider screens with a fine pointer also show a volume slider. Volume and mute follow the audio element across track changes and same-document visits. Reloading resets them.

On `swup:content:replace`, the player stops playback, releases the media source and removes the floating controls. The document retains the audio element and delegated listeners. The next visit resolves the new page's controls. A stale playback request cannot replace the active track.

## Refresh contract

The [fetcher](../scripts/fetch-playlists.mjs) reads catalog playlists, follows pagination only on the Apple Music API origin and validates the response before saving it. The [conversion helpers](../scripts/playlist-utils.mjs) group songs and music videos separately, request English metadata in batches of up to 100 IDs with `l=en-US`, and store only differences in `track.en`.

A weekly refresh selects entries marked `weekly: true` while preserving their positions in the full `PLAYLISTS` array. A change to `fetchedAt` alone does not trigger a data rewrite. A failed fetch leaves that playlist's previous data in place. Other playlists can still update. Removing an entry from the array does not delete its JSON file.

The [refresh workflow](../.github/workflows/refresh-playlists.yml) proposes data changes in a pull request. It avoids duplicate open refresh PRs. The [monitor](../.github/workflows/monitor-playlist-refresh.yml) tracks outstanding refresh PRs in a single issue. The [repository rules](../AGENTS.md#non-negotiable-guardrails) require an explicit request before approving a refresh workflow and prohibit closing or reopening the PR.

## Verification

[Conversion tests](../tests/unit/playlist-utils.test.mjs) cover selection, localization and change detection. [Replay tests](../tests/unit/replay-tracks.test.mjs) cover ranking and link conversion.

The [browser tests](../tests/ui/pages.spec.ts) check both language routes and start, switch and stop a preview in Chromium and WebKit. Chromium also checks mobile language switching with a playlist anchor and a Swup revisit.

After a placeholder build, run `PLAYLIST_TESTS=full pnpm test:ui --grep playlist` for all playlist scenarios in both browsers, including keyboard navigation, localized track labels, Replay rankings, playback errors and the `ended` handler. The tests serve silent audio locally.
