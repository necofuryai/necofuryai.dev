import type { CollectionEntry } from "astro:content";
import type { Locale } from "@i18n/translation";

type Post = CollectionEntry<"posts">;
type Bit = CollectionEntry<"bits">;

// An English translation lives at en/<slug>.md. Keep its entry id for render()
// and relative images, and use the original slug for links in either language.
function localizedEntries<T extends Post | Bit>(
	posts: T[],
	locale: Locale,
	includeDrafts: boolean,
	sharedFields: (original: T) => Partial<T["data"]>,
) {
	const visible = posts.filter((post) => includeDrafts || !post.data.draft);
	const entries = new Map(visible.map((post) => [post.id, post]));
	return visible
		.filter((post) => !post.id.startsWith("en/"))
		.map((original) => {
			const translation = entries.get(`en/${original.id}`);
			const entry = locale === "en" && translation ? translation : original;
			return {
				...entry,
				slug: original.id,
				hasEnglish: Boolean(translation),
				data: {
					...entry.data,
					...sharedFields(original),
					draft: original.data.draft || entry.data.draft,
					published: original.data.published,
					discussionNumber: original.data.discussionNumber,
					// Archive query parameters are shared across locales.
					tags: original.data.tags,
					lang: entry.data.lang || (entry === original ? "ja" : "en"),
					promotion: original.data.promotion || entry.data.promotion,
				},
			};
		})
		.sort((a, b) => b.data.published.getTime() - a.data.published.getTime());
}

export function localizedPosts(
	posts: Post[],
	locale: Locale,
	includeDrafts: boolean,
) {
	return localizedEntries(posts, locale, includeDrafts, (original) => ({
		reactionId: original.data.reactionId,
		category: original.data.category,
		series: original.data.series,
	}));
}

export function localizedBits(
	bits: Bit[],
	locale: Locale,
	includeDrafts: boolean,
) {
	return localizedEntries(bits, locale, includeDrafts, (original) => ({
		bitId: original.data.bitId,
		pinned: original.data.pinned,
	}));
}

export type LocalizedPost = ReturnType<typeof localizedPosts>[number];
export type LocalizedBit = ReturnType<typeof localizedBits>[number];
