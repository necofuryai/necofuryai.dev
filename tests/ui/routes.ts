import { readPostSources } from "./post-sources";

export const SITE_ORIGIN = "https://necofuryai.dev";
export const posts = readPostSources();
export const hello = posts.find(
	(post) => post.slug === "hello-world" && post.en,
);
export const firstPost = hello ?? posts.find((post) => post.ja);
export const hasPosts = Boolean(firstPost);
export const articlePath = firstPost ? `/posts/${firstPost.slug}/` : "/about/";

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

const listReady = hasPosts
	? 'main a[href^="/posts/"]'
	: 'main [data-empty-posts] a[href="/about/"]';
const japanesePages = [
	{ path: "/", ready: listReady },
	{ path: "/about/", ready: "main h1" },
	{ path: "/privacy/", ready: "main h1" },
	{ path: "/playlists/", ready: "main h1" },
	{ path: "/archive/", ready: listReady },
	...(hello ? [{ path: articlePath, ready: "#post-container" }] : []),
] as const;
export const cases = [
	...japanesePages,
	...japanesePages.map(({ path, ready }) => ({
		path: `/en${path}`,
		ready: ready.replace('"/', '"/en/'),
	})),
];
