# Site assets and social images

The commissioned banner and avatar are outside the [repository licenses](../README.md#ライセンス). Their terms prohibit submitting originals or derivatives to generative AI. This includes rendered pages, screenshots, crops, favicons and browser test artifacts. Follow the [artwork guardrails](../AGENTS.md#non-negotiable-guardrails). Agents may check only metadata, hashes and dimensions of real artwork. The owner handles visual review.

## Asset preparation

[Asset preparation](../scripts/prepare-site-assets.mjs) runs before `pnpm dev`, `pnpm start` and `pnpm build`. The [asset definitions](../scripts/site-assets.mjs) specify source hashes, dimensions and expected outputs. The pipeline checks real originals against their SHA-256 hashes and dimensions. It derives all formats for an asset from the same input.

| Output | Contract |
| --- | --- |
| Banner and avatar | Only the generated, Git-ignored `witch-banner.avif` and `witch-avatar.avif` belong in `src/assets/images/`. The image glob in `ImageWrapper` can publish every raster under `src/`. |
| Default social image | `public/og/witch-banner.jpg` is a 1200 × 630 JPEG. The crop uses source pixels, stays within the banner and has the exact 40:21 aspect ratio. It must be large enough to avoid upscaling. |
| Favicons | The square avatar is resized without cropping. Each PNG in `public/favicon/` must match the size and filename declared in [`AVATAR_FAVICONS`](../src/utils/seo/favicon.mjs). The maximum size is 512 px. |
| Article cards | The [post endpoint](../src/pages/post-cards/%5Bkey%5D.png.ts) and [Bit endpoint](../src/pages/bit-cards/%5Bkey%5D.png.ts) write 1200 × 630 PNGs under `/post-cards/` and `/bit-cards/`. The `/og/` directory is reserved for the default JPEG. |

## Source selection and isolation

Outside Workers Builds, `SITE_ASSETS_SOURCE` defaults to `placeholder`. The generated gradients match the originals' dimensions and exercise the same crop and resize constraints. CI and agents must use placeholders. Agents must never select `local` or `r2`. Before browser tests or inspection, build with placeholders in the same session and use only a preview server started from that build. CI can publish traces and screenshots on failure.

On Workers Builds, `resolveSource()` requires `r2` on `main` and `placeholder` on every other branch. A missing branch or a conflicting explicit source fails the build. Production deployments go through Workers Builds only. Deploying a local build could publish placeholders.

## Published output checks

[ImageWrapper](../src/components/common/ImageWrapper.astro) reads the imported image's dimensions and format and passes the image object to Astro. Reading its `src` directly can cause Astro to retain the full-size AVIF in the output. Paths beginning with `/` bypass Astro's conversion and responsive image generation.

The build prepares high-quality AVIF files directly from the PNG originals. Astro encodes the banner widths, avatar and local raster covers as AVIF without a fallback. [Markdown images](../src/plugins/rehype-feed-images.mjs) use AVIF for local raster files and keep SVGs as vectors. RSS reuses those URLs. Files in `public/` and externally hosted images retain their own formats.

After Astro renders the site, [the publication check](../scripts/check-published-assets.mjs) verifies the following.

- No WebP files appear anywhere under `dist/`.
- No raster file directly under `dist/_astro/` may match a PNG original or prepared AVIF by hash. Each asset needs at least one transformed copy. All copies with its filename stem must have the `.avif` extension and AVIF media type.
- The entries in `dist/og/` and `dist/favicon/` must match the declared outputs exactly. Each file must match its prepared copy, dimensions and format. Copies of the originals or prepared AVIFs fail the check.

The [asset tests](../tests/unit/site-assets.test.mjs) also check crop bounds, aspect ratio and agreement with the site's social image and favicon metadata.

## Article cards

The [renderer](../src/utils/seo/render-post-card.ts) combines an [independent SVG scene](../src/assets/post-card.svg) and text using Sharp and a pinned Zen Kaku Gothic New font. It reads no banner, avatar or article cover. The font stays in the build environment.

- Non-article pages use the [default social image](../src/utils/seo/og-image.mjs).
- A post with an HTTP(S) or root-relative cover URL uses the cover directly. A relative cover remains in the article body and gets a separate generated card.
- A Bit card shows its title, the publication date in Japan Standard Time and the localized name of the collection. Renaming a Bit file preserves its card URL because the key uses `bitId`.
- Both endpoints follow the [publication rules](languages.md). An English fallback shares the Japanese card. Draft Bits never generate cards, even in development.

The [card key](../src/utils/seo/post-card.ts) includes the source entry ID, displayed fields and template version. Increase `TEMPLATE_VERSION` when changing the artwork, typography or rendering logic so cached previews get a new URL.

## Portrait banner

[ImageWrapper](../src/components/common/ImageWrapper.astro) uses Astro's Sharp service to generate square AVIFs from the same prepared banner as the wide images. The centered crop keeps the full 2160px height and removes 840px from each side. There is no separate original or upload.

The `<picture>` source applies up to 767px wide when the viewport width is at most 65% of its height. In that range the 65vh banner box fits inside the square. Both images scale by height, so the visible area, face guide, credit and stars stay in place. [The source sizes](../src/utils/cover-image-srcset.mjs) use `65vh` for the square and derive the aspect ratio limit from the banner height. Wider or shorter viewports use the existing landscape candidates on the same high-priority `<img>`.

When changing the crop or banner height, verify the source selection on either side of the aspect ratio boundary, the initial request count, rotation and the geometry tests using placeholders.

## Banner credit placement

The credit in [MainGridLayout](../src/layouts/MainGridLayout.astro) must stay clear of the face and the navbar. The reference face box spans x 1100–2740 and y 940–1260 on the centered 3840 × 2160 banner. Below `md`, the text-only pill is 1.25rem tall and ends 0.25rem above the cards. The face position and card overlap depend on viewport height.

[Layout](../src/layouts/Layout.astro) hides `#banner-credit` below 596px in height on narrow screens to preserve 2px of clearance. At `md` and wider, it hides the credit below 514.3px to clear the 4.5rem navbar. Recompute these thresholds if the face box, `BANNER_HEIGHT`, `BANNER_HEIGHT_EXTEND`, `MAIN_PANEL_OVERLAPS_BANNER_HEIGHT`, `banner.position`, navbar height or credit offsets change. Include short screens such as 375 × 667 in layout checks.

Preserve the contractual text credits in the footer and `profileConfig.credit` below the bio. Only the artist's name links to their X profile in those two locations. The banner pill links its entire text.

## Banner stars

[BannerStars](../src/components/layout/BannerStars.astro) distributes decorative stars across the visible banner. The layout uses the same centered cover scale as the image to leave the face guide clear. Container queries thin out the stars where space is tight, including above and below the face on phones. On wide screens the stars also appear beside the navbar and cards. The credit remains unobstructed.

On desktop, the stars fade in after the banner finishes its 700ms slide between the home and article layouts. Below 596px in height or in forced colors the stars are hidden. Reduced motion keeps them still. Display Settings lets readers hide them across visits.

When adjusting the positions, run the banner geometry tests with the placeholder build. They project the face guide onto the resized image and check the stars at full size.

## Dark-mode fade

At `md` and wider in dark mode, a mask fades the bottom of `#banner-wrapper` into the page background. Keep `--banner-fade-length` equal to `MAIN_PANEL_OVERLAPS_BANNER_HEIGHT` so the visible image above the cards stays unchanged. Apply the mask to the wrapper because the banner itself may shift with `bannerOffset` on article pages.
