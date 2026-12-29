import { createRequire } from "node:module";
import sharp, { type CreateText } from "sharp";
import type { PostCard } from "./post-card.ts";

const require = createRequire(import.meta.url);
const fontfile = require.resolve(
	"@expo-google-fonts/zen-kaku-gothic-new/900Black/ZenKakuGothicNew_900Black.ttf",
);
const segments = new Intl.Segmenter("ja", { granularity: "grapheme" });

// Limit the amount of text sent to Pango. Keep graphemes intact and allow
// roughly twice as many Latin characters as full-width Japanese ones.
export function cardText(value: string, limit: number) {
	const text = value.replace(/[\s\p{Cc}]+/gu, " ").trim();
	let length = 0;
	for (const { segment, index } of segments.segment(text)) {
		length += /^[\x20-\x7e]$/.test(segment) ? 1 : 2;
		if (length > limit) return `${text.slice(0, index).trimEnd()}…`;
	}
	return text;
}

function escapeMarkup(value: string) {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");
}

async function label(
	text: string,
	color: string,
	size: number,
	width: number,
	height: number,
	wrap = false,
) {
	const options: CreateText = {
		text: `<span foreground="${color}">${escapeMarkup(text)}</span>`,
		font: `Zen Kaku Gothic New Heavy ${size}`,
		fontfile,
		rgba: true,
		width,
		wrap: wrap ? "word-char" : "none",
		spacing: 10,
	};
	const initial = sharp({ text: options });
	const dimensions = await initial.metadata();
	// With both width and height, sharp fits the text to the available box.
	const layer =
		dimensions.height > height || dimensions.width > width
			? sharp({ text: { ...options, height } })
			: initial;
	return layer.png().toBuffer({ resolveWithObject: true });
}

export async function layoutPostCard(card: PostCard) {
	const date = new Intl.DateTimeFormat(
		card.locale === "ja" ? "ja-JP" : "en-US",
		{
			year: "numeric",
			month: "long",
			day: "numeric",
			timeZone: "UTC",
		},
	).format(new Date(card.date));
	const category = cardText(card.category, 24);
	const [brand, title, published, topic] = await Promise.all([
		label(cardText(card.siteName, 38), "#d4ecff", 37, 480, 50),
		label(cardText(card.title, 108), "#ffffff", 116, 700, 276, true),
		label(date, "#cedeef", 31, 295, 45),
		category ? label(category, "#87edf0", 31, 324, 44) : undefined,
	]);
	const place = (layer: typeof title, left: number, center: number) => ({
		input: layer.data,
		left,
		top: Math.round(center - layer.info.height / 2),
	});
	const layers = [
		place(brand, 146, 91),
		place(title, 74, 298),
		place(published, 77, 500),
	];
	if (topic) {
		const divider = 77 + published.info.width + 27;
		layers.push({
			input: Buffer.from(
				'<svg xmlns="http://www.w3.org/2000/svg" width="3" height="32"><rect width="3" height="32" rx="1.5" fill="#6687b8"/></svg>',
			),
			left: divider,
			top: 484,
		});
		layers.push(place(topic, divider + 29, 500));
	}
	return layers;
}

export async function renderPostCard(card: PostCard, artwork: string) {
	return sharp(Buffer.from(artwork))
		.composite(await layoutPostCard(card))
		.png()
		.toBuffer();
}
