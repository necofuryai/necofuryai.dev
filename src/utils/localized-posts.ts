import type { CollectionEntry } from "astro:content";
import type { Locale } from "@i18n/translation";

type Post = CollectionEntry<"posts">;

// An English translation lives at en/<slug>.md. Keep its entry id for render()
// and relative images, and use the original slug for links in either language.
export function localizedPosts(
	posts: Post[],
	locale: Locale,
	includeDrafts: boolean,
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
					published: original.data.published,
					// Archive query parameters are shared across locales.
					tags: original.data.tags,
					category: original.data.category,
					lang: entry.data.lang || (entry === original ? "ja" : "en"),
					promotion: original.data.promotion || entry.data.promotion,
				},
			};
		})
		.sort((a, b) => b.data.published.getTime() - a.data.published.getTime());
}

export type LocalizedPost = ReturnType<typeof localizedPosts>[number];
