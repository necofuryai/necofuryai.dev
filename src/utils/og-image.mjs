/*
 * The default og:image. scripts/site-assets.mjs (the og entry of witch-banner in
 * SITE_ASSETS) writes it to public/ before each build, and Astro copies it to
 * dist/ unchanged. Keep the path and size in step with SITE_ASSETS;
 * tests/unit/site-assets.test.mjs fails when they drift apart.
 *
 * Kept free of imports: url-utils.ts re-exports it into the client bundle, and
 * the unit tests import it directly.
 */

export const DEFAULT_OG_IMAGE = Object.freeze({
	path: "/og/witch-banner.jpg",
	width: 1200,
	height: 630,
	type: "image/jpeg",
	alt: "necofuryai.dev のバナーイラスト (イラスト: こでびる)",
});

// Relative covers are rendered by astro:assets in the article, but have no
// public URL at the point where the social metadata is prepared.
export function hasPublicCover(image) {
	return Boolean(
		image && (image.startsWith("/") || /^https?:\/\//.test(image)),
	);
}

/*
 * Resolves the absolute URL for og:image, twitter:image, and JSON-LD. An
 * http(s) URL and a path under public/ (starting with "/") are used as given;
 * anything else (no image, an empty string, or a relative cover that
 * astro:assets resolves at build time and the head cannot reference) falls
 * back to the default image. The caller attaches metadata for the default
 * image or a generated post card. toUrl is url() from url-utils.ts, which
 * adds BASE_URL.
 */
export function resolveOgImage(image, site, toUrl) {
	if (!site) return undefined;
	if (hasPublicCover(image)) {
		const url = image.startsWith("/")
			? new URL(toUrl(image), site).href
			: image;
		return { url, isDefault: false };
	}
	return {
		url: new URL(toUrl(DEFAULT_OG_IMAGE.path), site).href,
		isDefault: true,
	};
}
