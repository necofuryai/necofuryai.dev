import assert from "node:assert/strict";
import { test } from "node:test";
import { localizedPosts } from "../../src/utils/localized-posts.ts";
import {
	popularPosts,
	relatedPosts,
	viewCount,
	viewPeriod,
} from "../../src/utils/post-discovery.ts";

function post(slug, overrides = {}) {
	return {
		id: slug,
		slug,
		data: {
			title: slug,
			published: new Date("2026-08-09"),
			tags: [],
			category: null,
			draft: false,
			...overrides,
		},
	};
}

const article = post("guide", {
	tags: ["GitHub Actions", "CI"],
	category: "Dev",
});

test("empty, solitary and unrelated articles do not produce placeholders", () => {
	assert.deepEqual(relatedPosts(article, []), []);
	assert.deepEqual(relatedPosts(article, [article, post("news")]), []);
	assert.deepEqual(
		relatedPosts(post("blank", { tags: [" "], category: " " }), [
			post("empty", { tags: [""], category: "" }),
			post("uncategorized"),
		]),
		[],
	);
	assert.deepEqual(popularPosts([], new Map()), []);
	assert.deepEqual(popularPosts([article], new Map([[article.slug, 7]])), []);
});

test("shared tags take priority, followed by category, recency and a stable slug", () => {
	const candidates = [
		article,
		post("guide", { tags: ["CI"] }),
		post("same-category", { category: "Dev" }),
		post("tie-b", { tags: ["ＣＩ", "ci", " CI "] }),
		post("tie-a", { tags: ["ci"] }),
		post("both", {
			tags: ["Github Actions", "CI", "ci"],
			published: new Date("2025-09-08"),
		}),
		post("category-and-tag", { tags: ["CI"], category: " dev " }),
		post("draft", {
			tags: ["CI", "GitHub Actions"],
			category: "Dev",
			draft: true,
		}),
	];
	const matches = relatedPosts(article, candidates);
	assert.deepEqual(
		matches.map(({ post }) => post.slug),
		["both", "category-and-tag", "tie-a"],
	);
	assert.deepEqual(matches[0].commonTags, ["Github Actions", "CI"]);
	assert.equal(matches[1].sameCategory, true);
	assert.equal(candidates[0], article);
	const [recent, old] = relatedPosts(article, [
		post("old", { category: "Dev", published: new Date("2024-01-03") }),
		post("recent", { category: "Dev" }),
	]);
	assert.equal(recent.post.slug, "recent");
	assert.equal(old.post.slug, "old");
});

test("original metadata ranks translated and fallback titles without admitting drafts or orphans", () => {
	const data = [
		article,
		post("en/guide"),
		post("second", { tags: ["CI"] }),
		post("en/second", { title: "Translated" }),
		post("third", { category: "Dev" }),
		post("en/third", { draft: true }),
		post("hidden", { draft: true }),
		post("en/hidden", { tags: ["CI"] }),
		post("en/orphan", { tags: ["CI"] }),
	];
	for (const lang of ["ja", "en"]) {
		const posts = localizedPosts(data, lang, false);
		const related = relatedPosts(
			posts.find((p) => p.slug === "guide"),
			posts,
		);
		assert.deepEqual(
			related.map(({ post }) => post.data.title),
			[lang === "ja" ? "second" : "Translated", "third"],
		);
		assert.equal(related[1].post.hasEnglish, false);
		assert.deepEqual(
			popularPosts(
				posts,
				new Map([
					["second", 7],
					["third", 10],
					["hidden", 999],
					["orphan", 999],
				]),
			).map(({ post }) => post.slug),
			["third", "second"],
		);
	}
});

test("rank up to five real counts, keeping ties deterministic without mutating the list", () => {
	const posts = [
		post("z"),
		post("b"),
		post("a"),
		post("latest", { published: new Date("2026-12-19") }),
		post("top"),
		post("last"),
		post("hidden", { draft: true }),
		post("no-data"),
	];
	assert.deepEqual(
		popularPosts(
			posts,
			new Map([
				["a", 1],
				["b", 0],
				["z", -2],
				["hidden", 11],
				["last", Number.NaN],
			]),
		),
		[],
	);
	const counts = new Map([
		["z", 10],
		["b", 10],
		["a", 10],
		["latest", 10],
		["top", 80],
		["last", 1],
		["hidden", 100],
	]);
	assert.deepEqual(
		popularPosts(posts, counts).map(({ post, views }) => [post.slug, views]),
		[
			["top", 80],
			["latest", 10],
			["a", 10],
			["b", 10],
			["z", 10],
		],
	);
	assert.equal(posts[0].slug, "z");
});

test("view labels include the actual reporting dates, even across years", () => {
	assert.equal(viewCount(1234, "ja"), "1,234 PV");
	assert.equal(viewCount(1, "en"), "1 view");
	assert.equal(viewCount(42, "en"), "42 views");
	for (const lang of ["ja", "en"]) {
		const period = viewPeriod(
			{ start: new Date("2026-12-29"), end: new Date("2027-01-27") },
			lang,
		);
		assert.match(period, /2026/);
		assert.match(period, /2027/);
	}
});
