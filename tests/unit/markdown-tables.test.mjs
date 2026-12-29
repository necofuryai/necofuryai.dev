import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";
import { rehypeFeedImages } from "../../src/plugins/rehype-feed-images.mjs";
import { rehypeTables } from "../../src/plugins/rehype-tables.mjs";
import { remarkBitThread } from "../../src/plugins/remark-bit-thread.js";
import {
	parseDirectiveNode,
	remarkBlockDirectives,
} from "../../src/plugins/remark-directive-rehype.js";
import { renderFeedContent } from "../../src/utils/markdown/rss-content.mjs";

const processor = await createMarkdownProcessor({
	syntaxHighlight: false,
	remarkPlugins: [
		remarkMath,
		remarkBlockDirectives,
		remarkBitThread,
		parseDirectiveNode,
	],
	rehypePlugins: [rehypeTables, rehypeKatex, rehypeFeedImages],
});
const table = [
	"| Name | Value | Link |",
	"| :--- | ---: | :---: |",
	"| **One** | 12 | [About](/about/) |",
	"| `key` | A \\| B | ![Ok](./check.png) |",
].join("\n");

test("Markdown tables keep column alignment, inline markup and image metadata", async () => {
	const { code, metadata } = await processor.render(table, {
		fileURL: new URL("file:///src/content/posts/test.md"),
	});
	assert.match(
		code,
		/<scroll-table><div [^>]*role="group" aria-label="表 1" tabindex="0"><table>/,
	);
	assert.match(code, /<th align="left" scope="col">Name<\/th>/);
	assert.match(code, /<th align="right" scope="col">Value<\/th>/);
	assert.match(code, /<th align="center" scope="col">Link<\/th>/);
	assert.match(code, /<td align="left"><strong>One<\/strong>/);
	assert.match(code, /<td align="center"><a href="\/about\/">About<\/a>/);
	assert.match(code, /<code>key<\/code>.*A \| B/s);
	assert.deepEqual(metadata.localImagePaths, ["./check.png"]);
	// Astro serializes the marker with its pending image transformation.
	assert.match(code, /<img [^>]*data-feed-image/);
	assert.match(
		code,
		/class="table-hint" hidden data-pagefind-ignore="".*横にスクロール/s,
	);
});

test("a table in a step and a quoted table stay in separate parts of an English Bit", async () => {
	const source = [
		`:::steps\n1. Check\n\n   ${table.replaceAll("\n", "\n   ")}\n:::`,
		"<!-- thread -->",
		`> ${table.replaceAll("\n", "\n> ")}`,
	].join("\n\n");
	const { code, metadata } = await processor.render(source, {
		fileURL: new URL("file:///src/content/bits/en/thread.md"),
	});
	assert.equal(metadata.frontmatter.threadCount, 2);
	assert.equal(code.match(/<scroll-table>/g)?.length, 2);
	assert.match(
		code,
		/data-bit-part="1".*<li>.*aria-label="Table 1".*<\/li>.*data-bit-part="2".*<blockquote>.*aria-label="Table 2"/s,
	);
	assert.equal(code.match(/Scroll horizontally/g)?.length, 2);
});

test("raw tables, fenced examples and math do not gain scroll wrappers", async () => {
	const html =
		'<table id="custom"><thead><tr><th>Label</th></tr></thead></table>';
	const { code } = await processor.render(
		[
			html,
			`~~~md\n${table}\n~~~`,
			"$$\n\\begin{matrix}1 & 2 \\\\ 3 & 4\\end{matrix}\n$$",
			"| Formula |\n| --- |\n| $x^2$ |",
		].join("\n\n"),
	);
	assert.ok(code.includes(html));
	assert.match(code, /<mtable\b/);
	assert.match(code, /<td><span class="katex">/);
	assert.equal(code.match(/<scroll-table>/g)?.length, 1);
});

test("RSS receives native tables and their contents without scroll controls", () => {
	const html = renderFeedContent(table, {
		postUrl: new URL("https://necofuryai.dev/posts/test/"),
		images: new Map([["./check.png", "/_astro/check.webp"]]),
	});
	assert.match(
		html,
		/<table>.*<thead>.*<th>Name<\/th>.*<tbody>.*<td>12<\/td>.*<\/table>/s,
	);
	assert.match(html, /<a href="\/about\/">About<\/a>/);
	assert.match(html, /<img src="https:\/\/necofuryai.dev\/_astro\/check.webp"/);
	assert.doesNotMatch(
		html,
		/scroll-table|table-viewport|tabindex|横にスクロール|Scroll horizontally/,
	);
});
