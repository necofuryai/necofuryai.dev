import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isBitSlug } from "../../src/utils/bits/bit-slug";
import { readPostSources } from "./post-sources";

export const SITE_ORIGIN = "https://necofuryai.dev";
export const posts = readPostSources();
export const hello = posts.find(
	(post) => post.slug === "hello-world" && post.en,
);
export const firstPost = hello ?? posts.find((post) => post.ja);
export const hasPosts = Boolean(firstPost);
export const articlePath = firstPost ? `/posts/${firstPost.slug}/` : "/about/";

// Derive series coverage from published originals, independently of the build.
export const installments = posts
	.flatMap(({ slug, ja, en }) =>
		ja?.series ? [{ ...ja.series, slug, ja: ja.title, en: en?.title }] : [],
	)
	.sort((a, b) => a.order - b.order);
export const seriesIds = [...new Set(installments.map((part) => part.id))];

export const bitsDirectory = new URL(
	"../../src/content/bits/",
	import.meta.url,
);
export const bits = existsSync(bitsDirectory)
	? readPostSources(fileURLToPath(bitsDirectory))
	: [];
const translatedBit = bits.find((bit) => bit.en);

export const locales = ["ja", "en"] as const;
export type Locale = (typeof locales)[number];

export function postUrl(slug: string, locale: Locale) {
	const prefix = locale === "en" ? "/en/posts/" : "/posts/";
	const url = new URL(`${prefix}${slug}/`, SITE_ORIGIN);
	if (!url.pathname.startsWith(prefix) || url.search || url.hash) {
		throw new Error(`Invalid post slug: ${slug}`);
	}
	return url;
}

export function bitUrl(slug: string, locale: Locale) {
	if (!isBitSlug(slug)) throw new Error(`Invalid bit slug: ${slug}`);
	const prefix = locale === "en" ? "/en/bits/" : "/bits/";
	return new URL(`${prefix}${slug}/`, SITE_ORIGIN);
}

const listReady = hasPosts
	? 'main a[href^="/posts/"]'
	: 'main [data-empty-posts] a[href="/about/"]';
const japanesePages = [
	{ path: "/", ready: listReady },
	{ path: "/about/", ready: "main h1" },
	{ path: "/privacy/", ready: "main h1" },
	{ path: "/playlists/", ready: "main h1" },
	{ path: "/bits/", ready: "main h1" },
	{ path: "/archive/", ready: listReady },
	...(seriesIds.length
		? [
				{ path: "/series/", ready: "main [data-series-page] h1" },
				...seriesIds.map((id) => ({
					path: `/series/${id}/`,
					ready: "main .series-parts a",
				})),
			]
		: []),
	...(hello ? [{ path: articlePath, ready: "#post-container" }] : []),
	...(translatedBit
		? [
				{
					path: bitUrl(translatedBit.slug, "ja").pathname,
					ready: "article[data-bit] h1",
				},
			]
		: []),
] as const;
export const cases = [
	...japanesePages,
	...japanesePages.map(({ path, ready }) => ({
		path: `/en${path}`,
		ready: ready.replace('"/', '"/en/'),
	})),
];
