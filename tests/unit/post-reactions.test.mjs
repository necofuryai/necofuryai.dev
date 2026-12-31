import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseFrontmatter } from "@astrojs/markdown-remark";
import { z } from "astro/zod";
import { localizedPosts } from "../../src/utils/localized-posts.ts";
import { postReactionCatalog } from "../../src/utils/reactions/post-catalog.ts";

const first = "b05d2774-5416-41bf-ad01-7ff66d4f886d";
const second = "f3da58f5-4adb-47e3-9f5b-2bf999cc7457";
const post = (id, reactionId, draft = false) => ({
	id,
	data: { reactionId, draft, published: new Date("2026-08-01") },
});

test("only published original posts with a reaction ID can receive stamps", () => {
	const sources = [
		post("guide/renamed", first),
		post("en/guide/renamed", second),
		post("en/orphan", second),
		post("draft", second, true),
		post("en/draft", second),
		post("without-stamps"),
	];
	assert.deepEqual(postReactionCatalog(sources), [first]);
	assert.deepEqual(postReactionCatalog([]), []);
	for (const locale of ["ja", "en"]) {
		const pages = localizedPosts(sources, locale, false);
		assert.deepEqual(
			pages.map((entry) => entry.data.reactionId),
			[first, undefined],
		);
	}
	const [fallback] = localizedPosts([post("new-path", first)], "en", false);
	assert.equal(fallback.data.reactionId, first);
	assert.throws(
		() =>
			postReactionCatalog([post("guide", first), post("copy", first, true)]),
		/Duplicate reactionId.*guide.*copy/,
	);
});

test("new-post assigns a stable UUID to each original but not its translation", (t) => {
	const root = mkdtempSync(join(tmpdir(), "new-post-stamps-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const script = fileURLToPath(
		new URL("../../scripts/new-post.js", import.meta.url),
	);
	function create(file) {
		execFileSync(process.execPath, [script, file], { cwd: root });
		const path = join(root, "src/content/posts", file);
		return parseFrontmatter(readFileSync(path, "utf8")).frontmatter;
	}
	const original = create("nested/topic.md");
	const next = create("sample.mdx");
	assert.equal(original.draft, true);
	assert.equal(z.uuidv4().parse(original.reactionId), original.reactionId);
	assert.equal(z.uuidv4().parse(next.reactionId), next.reactionId);
	assert.notEqual(original.reactionId, next.reactionId);
	assert.equal(create("en/nested/topic.md").reactionId, undefined);
});
