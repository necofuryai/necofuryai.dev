import { createHash } from "node:crypto";
import type { Locale } from "../i18n/translation.ts";
import { formatDateToYYYYMMDD } from "./date-utils.ts";
import type { LocalizedPost } from "./localized-posts.ts";
import { hasPublicCover } from "./og-image.mjs";

export const CARD_IMAGE = {
	width: 1200,
	height: 630,
	type: "image/png",
} as const;
// Bump when changing the artwork or typography to refresh cached previews.
const TEMPLATE_VERSION = 1;

export type PostCard = {
	title: string;
	category: string;
	date: string;
	locale: Locale;
	siteName: string;
};

// Only the post template and static endpoint import this server-side module.
export function getPostCard(
	{ id, data }: Pick<LocalizedPost, "id" | "data">,
	siteName: string,
) {
	if (hasPublicCover(data.image)) return;
	// The English fallback keeps the original entry ID and shares its card.
	const locale = id.startsWith("en/") ? "en" : "ja";
	const card: PostCard = {
		title: data.title.trim() || (locale === "en" ? "Untitled" : "無題"),
		category: data.category?.trim() || "",
		date: formatDateToYYYYMMDD(data.published),
		locale,
		siteName,
	};
	const hash = createHash("sha256")
		.update(JSON.stringify([TEMPLATE_VERSION, id, card]))
		.digest("hex")
		.slice(0, 20);
	const key = `${card.locale}-${hash}`;
	return {
		key,
		card,
		image: {
			path: `/post-cards/${key}.png`,
			...CARD_IMAGE,
			alt: `${card.title} — ${siteName}`,
		},
	};
}
