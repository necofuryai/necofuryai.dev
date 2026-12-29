import { createHash } from "node:crypto";
import { bitText } from "../../i18n/bits.ts";
import type { Locale } from "../../i18n/translation.ts";
import { formatDateToYYYYMMDD } from "../date-utils.ts";
import type { LocalizedBit, LocalizedPost } from "../localized-posts.ts";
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

// English fallback pages keep the original entry ID and share its card.
function cardLocale(id: string): Locale {
	return id.startsWith("en/") ? "en" : "ja";
}

export function getPostCard(
	{ id, data }: Pick<LocalizedPost, "id" | "data">,
	siteName: string,
) {
	if (hasPublicCover(data.image)) return;
	const locale = cardLocale(id);
	return makeCard("post-cards", id, {
		title: data.title.trim() || (locale === "en" ? "Untitled" : "無題"),
		category: data.category?.trim() || "",
		date: formatDateToYYYYMMDD(data.published),
		locale,
		siteName,
	});
}

// The renderer expects a YYYY-MM-DD calendar date. Bits display it in JST.
const bitDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" });

export function getBitCard(
	{ id, data }: Pick<LocalizedBit, "id" | "data">,
	siteName: string,
) {
	const locale = cardLocale(id);
	return makeCard("bit-cards", data.bitId, {
		title: data.title,
		category: bitText[locale].title,
		date: bitDate.format(data.published),
		locale,
		siteName,
	});
}

function makeCard(
	directory: "post-cards" | "bit-cards",
	id: string,
	card: PostCard,
) {
	const hash = createHash("sha256")
		.update(JSON.stringify([TEMPLATE_VERSION, id, card]))
		.digest("hex")
		.slice(0, 20);
	const key = `${card.locale}-${hash}`;
	return {
		key,
		card,
		image: {
			path: `/${directory}/${key}.png`,
			...CARD_IMAGE,
			alt: `${card.title} — ${card.siteName}`,
		},
	};
}
