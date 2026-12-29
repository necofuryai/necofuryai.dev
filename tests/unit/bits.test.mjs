import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeSlug from "rehype-slug";
import remarkDirective from "remark-directive";
import remarkMath from "remark-math";
import remarkSectionize from "remark-sectionize";
import { rehypeBitAnchors } from "../../src/plugins/rehype-bit-anchors.js";
import { remarkBitThread } from "../../src/plugins/remark-bit-thread.js";
import { parseDirectiveNode } from "../../src/plugins/remark-directive-rehype.js";
import { remarkExcerpt } from "../../src/plugins/remark-excerpt.js";
import { bitEntryId } from "../../src/utils/bits/bit-slug.ts";
import { bitSchema, validateBitIds } from "../../src/utils/bits/bit-source.ts";
import { localizedBits } from "../../src/utils/localized-posts.ts";

const firstId = "12729a71-32c0-4f94-a37a-e57c272c4f3d";
const secondId = "949e8908-53f7-40a4-9940-b27be87d195b";
const bit = (id, data = {}) => ({
	id,
	body: `Body of ${id}`,
	data: bitSchema.parse({
		bitId: firstId,
		title: id,
		published: new Date("2026-01-01T12:00:00+09:00"),
		...data,
	}),
});

test("only a direct Bits manuscript or its English counterpart gets a route ID", () => {
	assert.equal(bitEntryId("first-bit.md"), "first-bit");
	assert.equal(bitEntryId("en/first-bit.md"), "en/first-bit");
	assert.equal(bitEntryId("en\\first-bit.md"), "en/first-bit");
	for (const file of [
		"bad name.md",
		"ja/a.md",
		"en/en/a.md",
		"index.md",
		"a.mdx",
	]) {
		assert.throws(() => bitEntryId(file));
	}
});

test("Bits require a stable UUID, a nonempty title, a date and valid tags", () => {
	for (const invalid of [
		{ bitId: "unstable" },
		{ bitId: undefined },
		{ published: "today" },
		{ title: "  " },
		{ tags: [" "] },
		{ draft: "false" },
		{ pinned: "true" },
		{ pinned: 1 },
		{ slug: "other" },
	]) {
		assert.throws(() => bit("one", invalid));
	}
	assert.deepEqual(bit("one").data.tags, []);
	assert.equal(bit("one").data.draft, false);
	assert.equal(bit("one").data.pinned, false);
});

test("only translations of the same Bit share an ID, even if drafts load first", () => {
	const original = bit("one");
	const translation = bit("en/one", { lang: "en", draft: true });
	const other = bit("two", { bitId: secondId });
	validateBitIds([translation, other, original]);
	assert.throws(
		() => validateBitIds([translation, bit("two")]),
		/bits\/en\/one\.md and bits\/two\.md/,
	);
	assert.throws(
		() => validateBitIds([original, bit("two")]),
		/Duplicate bitId/,
	);
	assert.throws(
		() => validateBitIds([bit("en/one", other.data), original]),
		/must share bitId/,
	);
	assert.throws(() => validateBitIds([bit("one", { lang: "en" })]), /lang/);
});

test("translations use original IDs, tags and timestamps, preserving the chosen body", () => {
	const original = bit("one", { tags: ["Go"], promotion: true });
	const translated = bit("en/one", {
		tags: ["Other"],
		published: new Date("2026-01-02"),
	});
	const newer = bit("two", {
		bitId: secondId,
		published: new Date("2026-01-01T12:01:00+09:00"),
	});
	const bits = [translated, original, newer];
	const ja = localizedBits(bits, "ja", false);
	const en = localizedBits(bits, "en", false);
	assert.deepEqual(
		ja.map((item) => item.id),
		["two", "one"],
	);
	assert.deepEqual(
		en.map((item) => item.id),
		["two", "en/one"],
	);
	assert.deepEqual(
		en.map((item) => item.slug),
		["two", "one"],
	);
	assert.deepEqual(
		en.map((item) => item.hasEnglish),
		[false, true],
	);
	assert.deepEqual(
		en.map((item) => item.data.lang),
		["ja", "en"],
	);
	assert.equal(en[1].data.bitId, firstId);
	assert.equal(en[1].data.published, original.data.published);
	assert.deepEqual(en[1].data.tags, ["Go"]);
	assert.equal(en[1].data.promotion, true);
	assert.equal(en[1].body, translated.body);
	assert.deepEqual(translated.data.tags, ["Other"]);
});

test("only Japanese originals set pins and they do not reorder the latest feed", () => {
	const entries = [
		bit("old", { pinned: true }),
		bit("en/old", { pinned: false }),
		bit("new", { bitId: secondId, published: new Date("2026-03-01") }),
		bit("en/new", { bitId: secondId, pinned: true }),
		bit("hidden", { pinned: true, draft: true }),
		bit("en/hidden"),
		bit("en/orphan", { pinned: true }),
	];
	for (const locale of ["ja", "en"]) {
		const list = localizedBits(entries, locale, false);
		assert.deepEqual(
			list.map((item) => [item.slug, item.data.pinned]),
			[
				["new", false],
				["old", true],
			],
		);
	}
});

test("draft originals hide both versions and draft or missing translations fall back", () => {
	const bits = [
		bit("a", { draft: true }),
		bit("en/a"),
		bit("b", { bitId: secondId }),
		bit("en/b", { bitId: secondId, draft: true }),
		bit("en/orphan"),
	];
	for (const locale of ["ja", "en"]) {
		const visible = localizedBits(bits, locale, false);
		assert.deepEqual(
			visible.map((item) => item.id),
			["b"],
		);
		assert.equal(visible[0].hasEnglish, false);
	}
	assert.deepEqual(
		localizedBits(bits, "en", true).map((item) => item.id),
		["en/a", "en/b"],
	);
});

const processor = await createMarkdownProcessor({
	syntaxHighlight: false,
	remarkPlugins: [
		remarkMath,
		remarkBitThread,
		remarkExcerpt,
		remarkDirective,
		remarkSectionize,
		parseDirectiveNode,
	],
	rehypePlugins: [
		rehypeSlug,
		rehypeBitAnchors,
		[rehypeAutolinkHeadings, { behavior: "append" }],
	],
});

function render(body, path = "bits/example.md", frontmatter = {}) {
	return processor.render(body, {
		fileURL: new URL(`../../src/content/${path}`, import.meta.url),
		frontmatter,
	});
}

test("repeated heading and footnote anchors target their own Bit", async () => {
	const body =
		"## 補足\n\n[参照](#補足)[^a] [外部](/about/#other)\n\n[^a]: Note.";
	for (const slug of ["first", "second"]) {
		const { code } = await render(body, `bits/en/${slug}.md`);
		const prefix = `bit-${slug}--`;
		assert.ok(code.includes(`id="${prefix}補足"`));
		assert.ok(code.includes(`href="#${prefix}${encodeURIComponent("補足")}"`));
		assert.ok(code.includes(`href="#${prefix}user-content-fn-a"`));
		assert.ok(code.includes(`href="#${prefix}user-content-fnref-a"`));
		assert.ok(code.includes(`aria-describedby="${prefix}footnote-label"`));
		assert.ok(code.includes('href="/about/#other"'));
	}
	const { code } = await render(body, "posts/example.md");
	assert.ok(code.includes('id="補足"'));
});

test("thread parts stay separate across headings, with no fixed limit or exposed markers", async () => {
	const body = ["## Start\n\nFirst", "Next", "Three", "Four", "Last"].join(
		"\n\n<!-- thread -->\n\n",
	);
	const { code, metadata } = await render(body);
	assert.equal(metadata.frontmatter.threadCount, 5);
	assert.equal(metadata.frontmatter.excerpt, "First");
	assert.match(
		code,
		/First<\/p><\/section><\/div>\s*<div data-bit-part="2"><p>Next/,
	);
	assert.match(code, /<div data-bit-part="5"><p>Last<\/p><\/div>/);
	assert.doesNotMatch(code, /<!-- thread -->/);
	const post = await render("Article", "posts/example.md");
	assert.equal(post.code, "<p>Article</p>");
	assert.equal(post.metadata.frontmatter.threadCount, undefined);
});

test("examples, inline code and math are not thread boundaries", async () => {
	const body = [
		"~~~html\n<!-- thread -->\n~~~",
		"$$\n<!-- thread -->\n$$",
		"<!-- thread -->",
		"See `<!-- thread -->`",
	].join("\n\n");
	const { code, metadata } = await render(body);
	assert.equal(metadata.frontmatter.threadCount, 2);
	assert.equal(metadata.frontmatter.excerpt, "");
	assert.match(code, /<code[^>]*>.*thread/);
	const draft = await render("", "bits/blank.md", { draft: true });
	assert.equal(draft.metadata.frontmatter.excerpt, "");
});
