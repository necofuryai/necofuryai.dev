# Navbar and its float panels

[Navbar.astro](../src/components/navbar/Navbar.astro) and its language switch, theme controls, search and mobile menu live together in [`src/components/navbar/`](../src/components/navbar/).

## Keyboard navigation

The first Tab reveals the localized skip link below the navbar. Enter moves focus to `main#swup-container`, bypassing the navbar and sidebar. The link stays outside Swup's containers, so it looks up the current `main` on each activation. With JavaScript enabled, skipping preserves the URL and history, including playlist anchors. Without JavaScript, the native fragment link and `tabindex="-1"` on `main` provide the same focus target.

Keep `tabindex="-1"` on `body` too. OverlayScrollbars tests focus on a temporary element at the end of the document. It needs to restore focus to the body so the first Tab starts at the top of the page.

## Reduced motion

Swup's accessibility plugin checks `prefers-reduced-motion` on every visit. [The transition hooks](../src/utils/swup-lifecycle.ts) use the same animation flag to decide whether to extend the page and hide the table of contents during navigation. `src/styles/transition.css` limits entrance effects and smooth table-of-contents scrolling to `no-preference`. Keep content visible and the table of contents usable even when an animation never starts or is cancelled.

## Layout

[Layout.astro](../src/layouts/Layout.astro) initializes [scroll controls](../src/utils/scroll-controls.ts), [scrollbars](../src/utils/content-overflow.ts) and Swup hooks once per document. The navbar, sidebar, footer and body persist across visits. [PhotoSwipe](../src/utils/image-lightbox.ts) loads its bindings and styles only for pages with article images or a cover. The Swup hooks dispose of the gallery before replacing the article and check the new page on `page:view`. Keep the full viewer import deferred until someone opens an image.

On systems where native scrollbars overlay the page, the layout skips the OverlayScrollbars script unless a display equation approaches the viewport. Other systems load it once for the document body. While it loads, equations retain their native horizontal scrolling and keyboard focus. Swup discards pending setup for the outgoing article.

The article table of contents lives in [`src/components/toc/`](../src/components/toc/). The post template fills the layout’s `toc` slot so only posts load the script. Keep the `#toc` container on every page for Swup to replace. [TOC.astro](../src/components/toc/TOC.astro) renders the links and tracks the current section. [The floating panel](../src/components/toc/floating-toc.ts) reuses those links on smaller screens and in focus mode. The wide table of contents stays inert while the banner or a Swup transition hides it. If it contains focus when it disappears, focus moves to the main content without changing the scroll position. While its links have focus, the list follows the keyboard and drops its edge fade so the focus outline stays visible.

Astro passes the translated labels for the current page to navbar and archive islands at build time. Keep translation imports in those islands type-only so readers do not download all dictionaries.

Astro prerenders search and the theme switch so the navbar keeps its width while the Svelte islands load. Both controls are disabled until they can handle input. The theme icon follows the root element's `data-color-mode` from the first paint. Display settings stay client-only because the closed panel takes no space in the row.

At `lg` and above, links with an `icon` (RSS and GitHub) sit to the right of the theme switch. The page links sit between the site title and the language switch. The search field stays at `w-48` from `lg` and `w-60` from `xl`, so focusing it does not move the language switch or page links. Check the row at 1024px before adding a link or lengthening the site title.

Below `lg`, the menu shows the configured links in order and a toggle replaces the search field. The language switch stays visible in the navbar. The menu scrolls on short screens, leaving room for its 5.25rem top offset and 1rem below. Below 400px the title drops its home icon. Below 360px the icon buttons use 2.5rem squares and the card has narrower padding to fit at 320px. The top row animates its height only. Animating font size or padding can briefly push the menu outside the card when crossing `md`.

The navbar's height (`h-[4.5rem]`) also sets where `#banner-credit` is hidden at `md` and wider. Before changing it, read "Banner credit placement" in `docs/site-assets.md` and recompute the thresholds there.

## Visits across deployments

Moving an Astro or Svelte component can change its generated CSS selectors. Swup keeps the navbar, banner and back-to-top button in the document, so a new stylesheet can leave these elements unstyled. The stars and back-to-top button use stable selectors tied to their containers.

[Astro's configuration](../astro.config.mjs) generates one `data-site-build` value for all pages in a build. [The Swup hook](../src/utils/swup-lifecycle.ts) compares the incoming HTML with the current build before the head plugin changes any stylesheets. Cached pages from the same build continue to use Swup.

On a mismatch, link clicks use a native navigation to honor the destination fragment without adding a second history entry. Back and Forward reload the selected entry. Tabs opened before build IDs existed rely on the inline script in [Layout.astro](../src/layouts/Layout.astro), which Swup runs after the first swap.

After a reload, the browser can still traverse Swup history entries before Swup starts on idle. The inline script reloads the page if Back or Forward changes the path or query during this interval. A fragment change alone stays within the current document. The listener is removed on `swup:enable`.

## Language switch

`LanguageSwitch.astro` renders links for both languages at build time. It updates them after each Swup visit and on hash changes so archive filters, Bits filters and playlist years follow the visitor across languages. The Bits list also sends `bits:filter` after changing the current history entry in place. Since Swup keeps the navbar and sidebar, `data-no-swup` on these links and the `ignore` callback in `astro.config.mjs` let the browser load a new document when crossing languages. The URL selects the language without a cookie or automatic redirect.

Below `lg`, the link includes the space around the label. Each tap target is 44px high and 44px wide. Width drops to 38px below 375px and 32px below 360px to keep the targets separate from the title and search.

## Display preferences

[Layout.astro](../src/layouts/Layout.astro) reads `theme`, `hue` and `hideBannerStars` independently before the first paint. Missing, unreadable or invalid values fall back to the system color scheme, the configured hue and visible stars, respectively. The slider and the initial color use the same step size.

The navbar reads the current choices from the root element. [The settings helpers](../src/utils/setting-utils.ts) apply each user edit before trying to save it. Loading a page and following a system color change never write preferences. Swup keeps unsaved choices within the current document. A reload or language change reads storage again.

## Opening and closing the float panels

The menu, display settings, search and theme picker share `activePanel` in [navbar-panels.ts](../src/components/navbar/navbar-panels.ts). Its value is the open panel's ID or `null`. Astro renders the menu and the two static switches. The Svelte islands render their own panels from the same state. Keep the display settings island directly after its button so the next Tab reaches the settings before the theme switch opens its picker.

Buttons expose their panel through `aria-controls` and `aria-expanded`. The desktop search field points to the same panel as the mobile search button. At widths below `lg`, the theme button only cycles through themes. On wider screens, focus entering the theme switch group opens its picker. Moving between buttons inside the group must leave the state alone.

Closed panels are inert immediately, even during a fade. Only the closed state uses `transition-all` to delay `visibility: hidden`. When opening, visibility must change immediately so the next Tab can enter the panel.

## Closing the panels

Escape returns focus to the visible control before the panel becomes inert. In a search field, Escape cancels IME composition first. With text in the field it clears the query. An empty mobile field stays visible until the next Escape. When a desktop result returns focus to the input, the focus event must not restart the dismissed search.

The navbar sits outside Swup's containers. Its document listeners are installed once. Close the panel when a click or focus moves outside it and its controls, when a panel link is followed (including same-page and new-tab links), on `swup:visit:start` for history navigation, or on a change across the `lg` breakpoint. Hovering over the theme switch while typing must leave a pending search alone.

## Search (`Search.svelte`, `PagefindLoader`)

`Search.svelte` filters the shared Pagefind index by the language on `main`. Both inputs share a query. The live region outside the inert panel announces the result count, an empty result or an error in the current language. Editing the query clears the previous count so consecutive searches can announce the same total. Empty results and errors also appear in the panel. Clearing the field hides the message and closes the desktop panel. On mobile the panel stays open so the input remains available.

Both fields wait 300 ms after the last edit before searching. During IME composition, they ignore intermediate input and start the timer on `compositionend`. A final `input` event resets the same timer. Clearing the field or refocusing the desktop field takes effect immediately.

`PagefindLoader` installs `window.loadPagefind()` in production. Focusing the desktop input or opening mobile search starts the first import of `pagefind.js`. The import itself reports load failures, so there is no preliminary HEAD request. A query can also start the import if the input was filled without a focus event.

The loader shares one promise per document, including during initialization. Keep `data-swup-ignore-script` so Swup visits reuse that promise. `window.pagefind` stays undefined until initialization finishes. A failed load sets it to null until a full reload. Loading and query failures show an error with a reload suggestion. Only the latest query can update the panel. Edits, IME composition, panel dismissal and Swup visits invalidate pending work, including queries waiting for the import.
