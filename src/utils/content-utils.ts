import { type CollectionEntry, getCollection } from "astro:content";
import { existsSync } from "node:fs";
import I18nKey from "@i18n/i18nKey";
import { i18n, type Locale } from "@i18n/translation";
import { getCategoryUrl } from "@utils/url-utils.ts";

import { validateDiscussionNumbers } from "./discussions";
import { loadPostViews, type PostViews } from "./ga4-post-views";
import { localizedBits, localizedPosts } from "./localized-posts";
import { relatedPosts } from "./post-discovery";
import { buildPostSeries } from "./post-series";

export async function getSortedBits(
	locale: Locale,
	includeDrafts = !import.meta.env.PROD,
) {
	// The directory is created on demand by new-bit. Avoid asking Astro for
	// an absent collection on sites that have not written their first Bit.
	if (!existsSync("src/content/bits")) return [];
	return localizedBits(await getCollection("bits"), locale, includeDrafts);
}

export async function getBitPaths(locale: Locale) {
	return (await getSortedBits(locale)).map((entry) => ({
		params: { slug: entry.slug },
		props: { entry },
	}));
}

async function getRawSortedPosts(
	locale: Locale,
	includeDrafts = !import.meta.env.PROD,
) {
	return localizedPosts(await getCollection("posts"), locale, includeDrafts);
}

// The tabs, article cards and series routes share one published catalog per
// language during a build. Re-read the collection on edits in the dev server.
const seriesByLocale = new Map<
	Locale,
	Promise<ReturnType<typeof buildPostSeries>>
>();
export function getPostSeries(locale: Locale) {
	const cached = seriesByLocale.get(locale);
	if (cached !== undefined) return cached;
	const catalog = getRawSortedPosts(locale, false).then((posts) =>
		buildPostSeries(posts, locale),
	);
	if (import.meta.env.PROD) seriesByLocale.set(locale, catalog);
	return catalog;
}

export async function getPostPaths(locale: Locale) {
	const entries = await getSortedPosts(locale);
	const published = import.meta.env.PROD
		? entries
		: await getRawSortedPosts(locale, false);
	if (locale === "ja") {
		validateDiscussionNumbers([
			...published,
			...(await getSortedBits("ja", false)),
		]);
	}
	const series = await getPostSeries(locale);
	return entries.map((entry) => ({
		params: { slug: entry.slug },
		props: {
			entry,
			related: relatedPosts(entry, published),
			series:
				entry.data.series && !entry.data.draft
					? series.get(entry.data.series.id)
					: undefined,
		},
	}));
}

export async function getSeriesPaths(locale: Locale) {
	const groups = [...(await getPostSeries(locale)).values()];
	if (!groups.length) return [];
	groups.sort(
		(a, b) =>
			b.latest.getTime() - a.latest.getTime() || a.id.localeCompare(b.id),
	);
	return [
		{ params: { id: undefined }, props: { groups, series: undefined } },
		...groups.map((series) => ({
			params: { id: series.id },
			props: { groups: undefined, series },
		})),
	];
}

export async function getSortedPosts(
	locale: Locale,
	includeDrafts = !import.meta.env.PROD,
) {
	const sorted = await getRawSortedPosts(locale, includeDrafts);

	for (let i = 1; i < sorted.length; i++) {
		sorted[i].data.nextSlug = sorted[i - 1].slug;
		sorted[i].data.nextTitle = sorted[i - 1].data.title;
	}
	for (let i = 0; i < sorted.length - 1; i++) {
		sorted[i].data.prevSlug = sorted[i + 1].slug;
		sorted[i].data.prevTitle = sorted[i + 1].data.title;
	}

	return sorted;
}
export type PostForList = {
	slug: string;
	hasEnglish: boolean;
	data: CollectionEntry<"posts">["data"];
};
export async function getSortedPostsList(
	locale: Locale,
): Promise<PostForList[]> {
	const sortedFullPosts = await getRawSortedPosts(locale);

	// delete post.body
	const sortedPostsList = sortedFullPosts.map((post) => ({
		slug: post.slug,
		hasEnglish: post.hasEnglish,
		data: post.data,
	}));

	return sortedPostsList;
}

// All cards, pages and locales in this static build share one report, even
// when multiple routes render concurrently or the API is unavailable.
let views: Promise<PostViews | undefined> | undefined;
export function getPostViews() {
	if (
		!import.meta.env.PROD ||
		process.env.WORKERS_CI !== "1" ||
		process.env.WORKERS_CI_BRANCH !== "main"
	)
		return;
	views ??= getSortedPostsList("ja").then((posts) =>
		loadPostViews(
			posts.map((post) => post.slug),
			process.env,
		),
	);
	return views;
}

export type Tag = {
	name: string;
	count: number;
};

export async function getTagList(locale: Locale): Promise<Tag[]> {
	const allBlogPosts = await getRawSortedPosts(locale);

	const countMap: { [key: string]: number } = {};
	allBlogPosts.forEach((post: { data: { tags: string[] } }) => {
		post.data.tags.forEach((tag: string) => {
			if (!countMap[tag]) countMap[tag] = 0;
			countMap[tag]++;
		});
	});

	// sort tags
	const keys: string[] = Object.keys(countMap).sort((a, b) => {
		return a.toLowerCase().localeCompare(b.toLowerCase());
	});

	return keys.map((key) => ({ name: key, count: countMap[key] }));
}

export type Category = {
	name: string;
	count: number;
	url: string;
};

export async function getCategoryList(locale: Locale): Promise<Category[]> {
	const allBlogPosts = await getRawSortedPosts(locale);
	const count: { [key: string]: number } = {};
	allBlogPosts.forEach((post: { data: { category: string | null } }) => {
		if (!post.data.category) {
			const ucKey = i18n(I18nKey.uncategorized, locale);
			count[ucKey] = count[ucKey] ? count[ucKey] + 1 : 1;
			return;
		}

		const categoryName =
			typeof post.data.category === "string"
				? post.data.category.trim()
				: String(post.data.category).trim();

		count[categoryName] = count[categoryName] ? count[categoryName] + 1 : 1;
	});

	const lst = Object.keys(count).sort((a, b) => {
		return a.toLowerCase().localeCompare(b.toLowerCase());
	});

	const ret: Category[] = [];
	for (const c of lst) {
		ret.push({
			name: c,
			count: count[c],
			url: getCategoryUrl(c, locale),
		});
	}
	return ret;
}
