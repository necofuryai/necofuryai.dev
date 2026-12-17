import assert from "node:assert/strict";
import { test } from "node:test";
import { localizedPosts } from "../../src/utils/localized-posts.ts";

const post = (id, data = {}) => ({
	id,
	data: {
		published: new Date("2026-01-01"),
		draft: false,
		promotion: false,
		...data,
	},
});

test("translations keep the original slug, order and promotion disclosure without mutating entries", () => {
	const posts = [
		post("guides/astro", { promotion: true, tags: ["Astro"], category: "Web" }),
		post("en/guides/astro", { published: new Date("2026-05-01") }),
		post("newer", { published: new Date("2026-02-01") }),
	];
	const ja = localizedPosts(posts, "ja", false);
	const en = localizedPosts(posts, "en", false);
	assert.deepEqual(
		ja.map((entry) => entry.id),
		["newer", "guides/astro"],
	);
	assert.deepEqual(
		en.map((entry) => entry.id),
		["newer", "en/guides/astro"],
	);
	assert.deepEqual(
		en.map((entry) => entry.slug),
		ja.map((entry) => entry.slug),
	);
	assert.deepEqual(
		en.map((entry) => entry.hasEnglish),
		[false, true],
	);
	assert.equal(en[1].data.promotion, true);
	assert.equal(en[1].data.lang, "en");
	assert.equal(en[0].data.lang, "ja");
	assert.deepEqual(en[1].data.tags, ["Astro"]);
	assert.equal(en[1].data.category, "Web");
	assert.equal(en[1].data.published, posts[0].data.published);
	assert.equal(posts[1].data.promotion, false);
	assert.notEqual(ja[0].data, en[0].data);
});

test("neither a draft nor its translation can publish the other", () => {
	const posts = [
		post("a", { draft: true }),
		post("en/a"),
		post("b"),
		post("en/b", { draft: true }),
		post("en/orphan"),
	];
	for (const locale of ["ja", "en"]) {
		const visible = localizedPosts(posts, locale, false);
		assert.deepEqual(
			visible.map((entry) => entry.id),
			["b"],
		);
		assert.equal(visible[0].hasEnglish, false);
	}
	assert.deepEqual(
		localizedPosts(posts, "en", true).map((entry) => entry.id),
		["en/a", "en/b"],
	);
});
