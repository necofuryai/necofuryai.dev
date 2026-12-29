import assert from "node:assert/strict";
import { test } from "node:test";
import { localizedPosts } from "../../src/utils/localized-posts.ts";
import {
	buildPostSeries,
	seriesNeighbors,
	seriesSchema,
} from "../../src/utils/post-series.ts";

function post(id, order, fields = {}, extra = {}) {
	return {
		id,
		data: {
			title: id,
			published: new Date("2026-01-01"),
			draft: false,
			series: order ? { id: "go-http", order, ...fields } : undefined,
			...extra,
		},
	};
}

test("series metadata accepts URL-safe IDs and positive integer part numbers", () => {
	assert.ok(seriesSchema.safeParse({ id: "a".repeat(255), order: 1 }).success);
	assert.deepEqual(
		seriesSchema.parse({ id: "go-http-2", order: 2, title: "  入門  " }),
		{
			id: "go-http-2",
			order: 2,
			title: "入門",
		},
	);
	for (const invalid of [
		{},
		{ id: "" },
		{ id: "a".repeat(256) },
		{ id: "Go" },
		{ id: "../draft" },
		{ id: "a/b" },
		{ id: "a--b" },
		{ id: "a?b" },
		{ id: "foo#bar" },
		{ id: "-foo" },
		{ id: "foo-" },
		{ order: 0 },
		{ order: -1 },
		{ order: 1.5 },
		{ order: "2" },
		{ order: Number.MAX_SAFE_INTEGER + 1 },
		{ title: " " },
		{ titleEn: "" },
		{ typo: "wrong field" },
	]) {
		const input = Object.keys(invalid).length
			? { id: "go", order: 1, ...invalid }
			: invalid;
		assert.equal(
			seriesSchema.safeParse(input).success,
			false,
			JSON.stringify(input),
		);
	}
});

test("part numbers control navigation across gaps without changing publication order", () => {
	const posts = localizedPosts(
		[
			post("end", 10),
			post("start", 1, { title: "Go 入門" }),
			post("hidden", 2, { titleEn: "Draft title" }, { draft: true }),
			post("middle", 3, {}, { published: new Date("2026-03-01") }),
			post("other", 1, { id: "other", title: "Go 入門" }),
			post("unrelated"),
		],
		"ja",
		true,
	);
	const order = posts.map((p) => p.slug);
	const catalog = buildPostSeries(posts, "ja");
	assert.equal(catalog.size, 2);
	const group = catalog.get("go-http");
	assert.deepEqual(
		group.parts.map((part) => part.order),
		[1, 3, 10],
	);
	assert.equal(group.latest.toISOString(), "2026-03-01T00:00:00.000Z");
	assert.equal(group.title, "Go 入門");
	assert.equal(seriesNeighbors(group, "start").previous, undefined);
	assert.equal(seriesNeighbors(group, "end").next, undefined);
	assert.equal(seriesNeighbors(group, "middle").previous.slug, "start");
	assert.equal(seriesNeighbors(group, "middle").next.slug, "end");
	assert.equal(seriesNeighbors(group, "hidden"), undefined);
	assert.equal(seriesNeighbors(catalog.get("other"), "other").next, undefined);
	assert.deepEqual(
		posts.map((p) => p.slug),
		order,
	);
});

test("English pages use Japanese membership and numbering with localized titles and slugs", () => {
	const entries = [
		post("guides/intro", 1, { title: "入門", titleEn: "Getting started" }),
		post("en/guides/intro", 99, { id: "ignored" }, { title: "Introduction" }),
		post("guides/next", 2, {}, { title: "次の手順" }),
		post("en/guides/next", 2, {}, { draft: true }),
		post("standalone"),
		post("en/standalone", 3),
		post("draft", 1, { id: "hidden" }, { draft: true }),
		post("en/draft", 1, { id: "hidden" }),
		post("en/orphan", 1, { id: "orphan" }),
	];
	const en = buildPostSeries(localizedPosts(entries, "en", false), "en");
	assert.deepEqual([...en.keys()], ["go-http"]);
	const group = en.get("go-http");
	assert.equal(group.title, "Getting started");
	assert.equal(group.lang, "en");
	assert.deepEqual(
		group.parts.map((p) => [p.slug, p.order, p.title, p.hasEnglish]),
		[
			["guides/intro", 1, "Introduction", true],
			["guides/next", 2, "次の手順", false],
		],
	);
	assert.equal(entries[1].data.series.order, 99);
});

test("draft titles are never used, and a series can start with only one published part", () => {
	const entries = [
		post("first", 1, { title: "日本語" }, { draft: true }),
		post("later", 2),
	];
	assert.equal(buildPostSeries([], "ja").size, 0);
	assert.equal(
		buildPostSeries(localizedPosts(entries.slice(0, 1), "en", true), "en").size,
		0,
	);
	const single = buildPostSeries(localizedPosts(entries, "en", true), "en").get(
		"go-http",
	);
	assert.equal(single.title, "go-http");
	assert.equal(single.parts.length, 1);
	entries[1].data.series.title = "公開タイトル";
	const fallback = buildPostSeries(
		localizedPosts(entries, "en", false),
		"en",
	).get("go-http");
	assert.equal(fallback.title, "公開タイトル");
	assert.equal(fallback.lang, "ja");
});

test("rejects ambiguous series numbers and conflicting names in either language", () => {
	const first = post("first", 1, { title: "入門", titleEn: "Introduction" });
	const groupWith = (other) =>
		buildPostSeries(localizedPosts([first, other], "ja", false), "ja");
	assert.throws(
		() => groupWith(post("again", 1)),
		/go-http.*第1回.*first.*again/,
	);
	assert.throws(
		() => groupWith(post("other", 2, { title: "別名" })),
		/go-http.*title.*other/,
	);
	assert.throws(
		() => groupWith(post("other", 2, { titleEn: "Different" })),
		/go-http.*titleEn.*other/,
	);
	assert.doesNotThrow(() =>
		groupWith(post("next", 2, { title: "入門", titleEn: "Introduction" })),
	);
});
