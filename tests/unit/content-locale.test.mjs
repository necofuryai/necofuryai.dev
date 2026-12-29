import assert from "node:assert/strict";
import { test } from "node:test";
import { contentLocale } from "../../src/plugins/utils/content-locale.mjs";

function locale(path, lang) {
	return contentLocale({ path, data: { astro: { frontmatter: { lang } } } });
}

test("an explicit manuscript language takes precedence over the file path", () => {
	assert.equal(locale("/src/content/posts/en/post.md", "ja"), "ja");
	for (const lang of ["en", "en-US", "EN_gb"]) {
		assert.equal(locale("/src/content/posts/post.md", lang), "en");
	}
	assert.equal(locale("/src/content/posts/post.md", "english"), "ja");
});

test("English paths work for every Markdown collection without a language", () => {
	for (const collection of ["posts", "bits", "spec"]) {
		const path = `/src/content/${collection}/en/example.md`;
		assert.equal(locale(path), "en");
		assert.equal(locale(path.replaceAll("/", "\\"), ""), "en");
	}
});

test("unrelated en directories and similar names do not change the default language", () => {
	assert.equal(locale("/en/src/content/posts/post.md"), "ja");
	assert.equal(locale("/src/content/bits/enough.md"), "ja");
	assert.equal(locale("/src/content/spec/about.md"), "ja");
});
