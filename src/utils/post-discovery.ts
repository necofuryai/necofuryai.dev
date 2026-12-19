import type { Locale } from "../i18n/translation.ts";
import type { PostForList } from "./content-utils.ts";
import type { PostViews } from "./ga4-post-views.ts";

function newestFirst(a: PostForList, b: PostForList) {
	return (
		b.data.published.getTime() - a.data.published.getTime() ||
		(a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0)
	);
}

function normalize(value: string) {
	return value.normalize("NFKC").trim().toLowerCase();
}

function tags(post: PostForList) {
	const unique = new Map<string, string>();
	for (const tag of post.data.tags) {
		const key = normalize(tag);
		if (key && !unique.has(key)) unique.set(key, tag.trim());
	}
	return unique;
}

// Tags and categories come from the original post in both languages.
// Keep only real connections, even when fewer than three posts match.
export function relatedPosts(current: PostForList, posts: PostForList[]) {
	const currentTags = tags(current);
	const category = normalize(current.data.category ?? "");
	return posts
		.filter((post) => post.slug !== current.slug && !post.data.draft)
		.map((post) => {
			const commonTags = [...tags(post)]
				.filter(([key]) => currentTags.has(key))
				.map(([, label]) => label);
			const sameCategory =
				category !== "" && category === normalize(post.data.category ?? "");
			return { post, commonTags, sameCategory };
		})
		.filter(({ commonTags, sameCategory }) => commonTags.length || sameCategory)
		.sort(
			(a, b) =>
				b.commonTags.length - a.commonTags.length ||
				Number(b.sameCategory) - Number(a.sameCategory) ||
				newestFirst(a.post, b.post),
		)
		.slice(0, 3);
}

export function popularPosts(
	posts: PostForList[],
	counts: ReadonlyMap<string, number>,
) {
	const ranked = posts
		.filter((post) => !post.data.draft)
		.map((post) => ({ post, views: counts.get(post.slug) ?? 0 }))
		.filter(({ views }) => Number.isSafeInteger(views) && views > 0)
		.sort((a, b) => b.views - a.views || newestFirst(a.post, b.post));
	return ranked.length > 1 ? ranked.slice(0, 5) : [];
}

export function viewCount(count: number, locale: Locale) {
	const amount = count.toLocaleString(locale);
	if (locale === "ja") return `${amount} PV`;
	return `${amount} ${count === 1 ? "view" : "views"}`;
}

export function viewPeriod({ start, end }: PostViews, locale: Locale) {
	return new Intl.DateTimeFormat(locale, {
		timeZone: "UTC",
		year: "numeric",
		month: "short",
		day: "numeric",
	}).formatRange(start, end);
}
