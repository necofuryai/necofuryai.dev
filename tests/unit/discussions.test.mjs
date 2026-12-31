import assert from "node:assert/strict";
import { test } from "node:test";
import {
	discussionUrl,
	validateDiscussionNumbers,
} from "../../src/utils/discussions.ts";
import {
	localizedBits,
	localizedPosts,
} from "../../src/utils/localized-posts.ts";

test("only a positive GitHub discussion number can select a public thread", () => {
	assert.equal(
		discussionUrl(17),
		"https://github.com/necofuryai/blog-comments/discussions/17",
	);
	for (const value of [-1, 0, 1.25, 2 ** 31, "17", "1/path", null]) {
		assert.throws(() => discussionUrl(value));
	}
});

const entry = (id, discussionNumber, draft = false) => ({
	id,
	data: {
		discussionNumber,
		draft,
		published: new Date("2026-08-21"),
		bitId: id,
	},
});

test("the original owns the number for both languages, including fallback pages", () => {
	for (const localize of [localizedBits, localizedPosts]) {
		const sources = [
			entry("first", 17),
			entry("en/first", 55),
			entry("second", 42),
			entry("en/second", undefined, true),
			entry("third"),
			entry("en/third", 42),
			entry("draft", 100, true),
		];
		for (const locale of ["ja", "en"]) {
			const pages = localize(sources, locale, false);
			assert.deepEqual(
				pages.map((page) => page.data.discussionNumber),
				[17, 42, undefined],
			);
		}
	}
});

test("different originals cannot use the same discussion", () => {
	const post = entry("article", 9);
	assert.doesNotThrow(() =>
		validateDiscussionNumbers([
			post,
			entry("bit", 3),
			entry("no-thread"),
			entry("other"),
		]),
	);
	assert.throws(
		() => validateDiscussionNumbers([post, entry("bit", 9)]),
		/Discussion #9.*article.*bit/,
	);
});
