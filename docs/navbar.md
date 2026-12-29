# Navbar and its float panels

This is the detailed reference for the navbar (`src/components/Navbar.astro`), its float panels, and the search islands, moved out of `AGENTS.md`.

## Keyboard navigation

The first Tab reveals the localized skip link below the navbar. Enter moves focus to `main#swup-container`, bypassing the navbar and sidebar. The link stays outside Swup's containers, so it looks up the current `main` on each activation. With JavaScript enabled, skipping preserves the URL and history, including playlist anchors. Without JavaScript, the native fragment link and `tabindex="-1"` on `main` provide the same focus target.

Keep `tabindex="-1"` on `body` too. OverlayScrollbars tests focus on a temporary element at the end of the document. It needs to restore focus to the body so the first Tab starts at the top of the page.

## Reduced motion

Swup's accessibility plugin checks `prefers-reduced-motion` on every visit. `Layout.astro` uses the same animation flag to decide whether to extend the page and hide the table of contents during navigation. `src/styles/transition.css` limits entrance effects and smooth table-of-contents scrolling to `no-preference`. Keep content visible and the table of contents usable even when an animation never starts or is cancelled.

## Layout

At `lg` and above, links with an `icon` (RSS and GitHub) sit to the right of the theme switch. The page links sit between the site title and the language switch. The search field stays at `w-48` from `lg` and `w-60` from `xl`, so focusing it does not move the language switch or page links. Check the row at 1024px before adding a link or lengthening the site title.

Below `lg`, the menu shows the configured links in order and a toggle replaces the search field. The language switch stays visible in the navbar. The menu scrolls on short screens, leaving room for its 5.25rem top offset and 1rem below. Below 400px the title drops its home icon. Below 360px the icon buttons use 2.5rem squares and the card has narrower padding to fit at 320px. The top row animates its height only. Animating font size or padding can briefly push the menu outside the card when crossing `md`.

The navbar's height (`h-[4.5rem]`) also sets where `#banner-credit` is hidden at `md` and wider. Before changing it, read "Banner credit placement" in `docs/site-assets.md` and recompute the thresholds there.

## Language switch

`LanguageSwitch.astro` renders links for both languages at build time. It updates them after each Swup visit and on hash changes so archive filters, Bits filters and playlist years follow the visitor across languages. The Bits list also sends `bits:filter` after changing the current history entry in place. Since Swup keeps the navbar and sidebar, `data-no-swup` on these links and the `ignore` callback in `astro.config.mjs` let the browser load a new document when crossing languages. The URL selects the language without a cookie or automatic redirect.

Below `lg`, the link includes the space around the label. Each tap target is 44px high and 44px wide. Width drops to 38px below 375px and 32px below 360px to keep the targets separate from the title and search.

## Opening and closing the float panels

The float panels (`#nav-menu-panel`, `#search-panel`, `#display-setting`, `#light-dark-panel`) open and close by toggling `.float-panel-closed`. It hides a panel with `visibility` as well as opacity, because opacity and `pointer-events` alone leave its links and inputs in the Tab order. Tailwind 4's `transition` does not include `visibility`, so a panel that should fade out when it closes needs `transition-all`. A panel transitions with the `transition-property` of its new state. `#light-dark-panel` opens when focus enters its switch, so it carries `transition-all` only while closed and `transition` while open. Its visibility therefore flips at once when it opens: if visibility were transitioned there too, it would stay hidden for the first frame, and an immediate Tab would skip the theme buttons.

## Closing the panels on navigation

The navbar sits outside the Swup containers and persists across visits, and `setClickOutsideToClose` ignores clicks inside a panel. `Layout.astro` therefore closes the panels when a link inside one is clicked, which also covers a link to the current page (Swup only scrolls) and a link that opens a new tab, and again on Swup's `visit:start` for back and forward. If focus is inside the panel (after keyboard selection, and in Chromium after a mouse click too), the click handler first returns focus to the panel's switch, because a hidden link would otherwise keep the focus. Svelte state (`panelOpen`) drives `#light-dark-panel`; never toggle its class from outside.

## Search (`Search.svelte`, `PagefindLoader`)

`Search.svelte` filters the shared Pagefind index by the language on `main`. Both inputs share a query. A successful search with no matches displays the current language in a status message. Clearing the field hides the message and closes the desktop panel. On mobile the panel stays open so the input remains available.

Both fields wait 300 ms after the last edit before searching. During IME composition, they ignore intermediate input and start the timer on `compositionend`. A final `input` event resets the same timer. Clearing the field or refocusing the desktop field takes effect immediately.

`PagefindLoader` installs `window.loadPagefind()` in production. Focusing the desktop input or opening mobile search starts the first import of `pagefind.js`. The import itself reports load failures, so there is no preliminary HEAD request. A query can also start the import if the input was filled without a focus event.

The loader shares one promise per document, including during initialization. Keep `data-swup-ignore-script` so Swup visits reuse that promise. `window.pagefind` stays undefined until initialization finishes. A failed load sets it to null until a full reload. Loading and query failures show an error with a reload suggestion. Only the latest query can update the panel. Edits, IME composition and Swup visits invalidate pending work, including queries waiting for the import.
