import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import sharp from "sharp";
import {
	localizedBits,
	localizedPosts,
} from "../../src/utils/localized-posts.ts";
import { getBitCard, getPostCard } from "../../src/utils/seo/post-card.ts";
import {
	cardText,
	layoutPostCard,
	renderPostCard,
} from "../../src/utils/seo/render-post-card.ts";

const site = "necofuryai.dev";
const post = (id, data = {}) => ({
	id,
	data: {
		title: "Hello World",
		published: new Date("2026-07-18T00:00:00Z"),
		category: "General",
		...data,
	},
});

const bit = (id, data = {}) => ({
	id,
	data: {
		bitId: "86381af5-e197-48f1-a678-dae13b507d09",
		title: "新年の投稿",
		published: new Date("2026-12-31T15:00:00Z"),
		...data,
	},
});

test("only a cover with a public URL takes precedence over the article card", () => {
	for (const image of [
		"https://example.com/photo.jpg",
		"http://example.com/a",
		"/cover.png",
	]) {
		assert.equal(getPostCard(post("blog", { image }), site), undefined);
	}
	const original = getPostCard(post("blog"), site);
	for (const image of ["", "./cover.png", "images/cover.avif"]) {
		assert.deepEqual(getPostCard(post("blog", { image }), site), original);
	}
});

test("card URLs stay stable across body edits and change with the article ID and displayed fields", () => {
	const id = "開発/手順";
	const original = getPostCard(post(id), site);
	assert.match(original.image.path, /^\/post-cards\/ja-[0-9a-f]{20}\.png$/);
	assert.equal(original.image.alt, `Hello World — ${site}`);
	assert.equal(
		getPostCard(
			post(id, { description: "New description", nextTitle: "Next" }),
			site,
		).key,
		original.key,
	);
	for (const changed of [
		getPostCard(post("別の記事"), site),
		getPostCard(post(id, { title: "別のタイトル" }), site),
		getPostCard(post(id, { category: null }), site),
		getPostCard(post(id, { published: new Date("2026-07-19") }), site),
		getPostCard(post(id), "example.com"),
	]) {
		assert.notEqual(changed.key, original.key);
	}
});

test("only published translations get separate cards, even with identical titles", () => {
	const original = post("guide");
	const translation = post("en/guide", {
		category: null,
		published: new Date("2026-09-01"),
	});
	const ja = getPostCard(original, site);
	const [english] = localizedPosts([original, translation], "en", false);
	const en = getPostCard(english, site);
	assert.match(en.image.path, /^\/post-cards\/en-[0-9a-f]{20}\.png$/);
	assert.deepEqual(en.card, { ...ja.card, locale: "en" });
	const [fallback] = localizedPosts(
		[original, post("en/guide", { draft: true })],
		"en",
		false,
	);
	assert.deepEqual(getPostCard(fallback, site), ja);
});

test("Bits use the original JST day and localized labels while post cards keep UTC", () => {
	const original = bit("new-year");
	const translation = bit("en/new-year", {
		title: "New Year",
		published: new Date("2027-02-03"),
	});
	const ja = getBitCard(original, site);
	assert.match(ja.key, /^ja-[0-9a-f]{20}$/);
	assert.deepEqual(ja.image, {
		path: `/bit-cards/${ja.key}.png`,
		width: 1200,
		height: 630,
		type: "image/png",
		alt: `新年の投稿 — ${site}`,
	});
	assert.deepEqual(ja.card, {
		title: "新年の投稿",
		category: "あたらしいインターネッツ",
		date: "2027-01-01",
		locale: "ja",
		siteName: site,
	});
	const [english] = localizedBits([original, translation], "en", false);
	const en = getBitCard(english, site);
	assert.match(en.image.path, /^\/bit-cards\/en-[0-9a-f]{20}\.png$/);
	assert.deepEqual(en.card, {
		...ja.card,
		title: "New Year",
		category: "Bits",
		locale: "en",
	});
	const published = original.data.published;
	const earlier = bit("new-year", {
		published: new Date(published.getTime() - 1),
	});
	assert.equal(getBitCard(earlier, site).card.date, "2026-12-31");
	assert.equal(
		getPostCard(post("new-year", { published }), site).card.date,
		"2026-12-31",
	);
});

test("Bits share fallback cards and retain their URLs across slug changes", () => {
	const original = bit("new-year");
	const ja = getBitCard(original, site);
	for (const entries of [
		[original],
		[original, bit("en/new-year", { draft: true, title: "Draft" })],
	]) {
		const [fallback] = localizedBits(entries, "en", false);
		assert.deepEqual(getBitCard(fallback, site), ja);
	}
	assert.deepEqual(getBitCard(bit("renamed"), site), ja);
	for (const data of [
		{ bitId: "20e1c810-9682-4730-a3b8-ecf77f2ba08d" },
		{ title: "改題" },
		{ published: new Date("2027-01-02") },
	]) {
		assert.notEqual(getBitCard(bit("new-year", data), site).key, ja.key);
	}
});

test("display text preserves grapheme clusters and keeps the full title in alt text", () => {
	assert.equal(cardText("   A\nB\tC  ", 8), "A B C");
	assert.equal(cardText("文字と英語", 6), "文字と…");
	assert.equal(cardText("Aか\u3099B", 3), "Aか\u3099…");
	assert.equal(cardText("👩‍💻ABC", 2), "👩‍💻…");
	const title = "技術ブログ".repeat(40);
	assert.equal(
		getPostCard(post("long", { title }), site).image.alt,
		`${title} — ${site}`,
	);
});

test("blank titles have a localized label instead of an empty text layer", () => {
	for (const [id, label] of [
		["blank", "無題"],
		["en/blank", "Untitled"],
	]) {
		const result = getPostCard(post(id, { title: "   " }), site);
		assert.equal(result.card.title, label);
		assert.equal(result.image.alt, `${label} — ${site}`);
	}
});

test("card rendering fits long titles and treats markup as literal text", async () => {
	const artwork = readFileSync(
		new URL("../../src/assets/post-card.svg", import.meta.url),
		"utf8",
	);
	for (const [id, title, category] of [
		["hello", "日本語のタイトルと GitHub Actions ".repeat(8), "開発 & テスト"],
		["en/hello", "W".repeat(200), null],
		["markup", 'C++ <vector> & "コード" </span>', "<b>Web</b>"],
	]) {
		const { card } = getPostCard(post(id, { title, category }), site);
		const layers = await layoutPostCard(card);
		assert.equal(layers.length, category ? 5 : 3);
		// Test the actual typeset bounds, not pixels or an OS-specific snapshot.
		const [brand, heading, published, divider, topic] = await Promise.all(
			layers.map(async ({ input, top, left }) => {
				const { width, height } = await sharp(input).metadata();
				return { top, left, bottom: top + height, right: left + width };
			}),
		);
		assert.ok(brand.bottom < heading.top && heading.bottom < published.top);
		assert.ok(heading.right < 790, "title overlaps the night sky illustration");
		if (category) {
			assert.ok(published.right < divider.left && divider.right < topic.left);
			assert.ok(topic.right < 770);
		}
		const png = await renderPostCard(card, artwork);
		const { format, width, height } = await sharp(png).metadata();
		assert.deepEqual([format, width, height], ["png", 1200, 630]);
	}
});
