import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { readPostSources } from "../ui/post-sources.ts";

function readFixture(t, posts) {
	const root = mkdtempSync(join(tmpdir(), "post-sources-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	for (const [file, fields] of Object.entries(posts)) {
		const path = join(root, file);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(
			path,
			`---\ntitle: ${file}\npublished: 2026-07-17\n${fields}\n---\n\ndraft: true\n\n~~~\n## Example\n~~~\n\n## Heading for ${file}\n`,
		);
	}
	return readPostSources(root);
}

test("source expectations distinguish translations, fallbacks and missing routes", (t) => {
	const posts = readFixture(t, {
		"draft.md": "draft: true",
		"en/draft.md": "",
		"en/orphan.md": "",
		"original.md": "tags: [Blog]",
		"pending.md": "draft: false",
		"en/pending.md": "draft: true",
		"series/My Post/index.md": "",
		"en/series/My Post/index.md": "lang: en_US",
	});
	assert.deepEqual(
		posts.map(({ slug, ja, en }) => [slug, ja?.title, en?.title]),
		[
			["draft", undefined, undefined],
			["original", "original.md", undefined],
			["orphan", undefined, undefined],
			["pending", "pending.md", undefined],
			[
				"series/my-post",
				"series/My Post/index.md",
				"en/series/My Post/index.md",
			],
		],
	);
	assert.equal(posts.at(-1).en.lang, "en-US");
	assert.deepEqual(posts[1].ja.tags, ["Blog"]);
	assert.equal(posts[1].ja.heading, "Heading for original.md");
});

test("source expectations honor explicit IDs and preserve nested Unicode slugs", (t) => {
	const posts = readFixture(t, {
		"notes.mdx": "slug: guides/intro",
		"en/notes.mdx": "slug: en/guides/intro",
		"手順/基本.md": "",
	});
	assert.deepEqual(
		posts.map(({ slug }) => slug),
		["guides/intro", "手順/基本"],
	);
	assert.equal(posts[0].en.lang, "en");
	assert.equal(posts[1].ja.published.toISOString(), "2026-07-17T00:00:00.000Z");
});

test("a duplicate ID cannot silently replace another source", (t) => {
	assert.throws(
		() => readFixture(t, { "guide.md": "", "guide/index.md": "draft: true" }),
		/Duplicate post ID "guide"/,
	);
});

test("an empty scan cannot silently disable publication checks", (t) => {
	assert.throws(() => readFixture(t, {}), /No post sources/);
});
