import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseMarkdown } from "../../scripts/markdown-source.ts";
import { splitBitThread } from "../../src/plugins/remark-bit-thread.js";

// An HTML comment left in a published post leaks in three places: the page
// source (the unified pipeline passes it through), rss.xml (markdown-it runs
// with html disabled, so the feed shows it as text), and the post card, which
// shows the first paragraph, comment included, when `description` is empty.
// Comments are fine as drafting notes, so `draft: true` posts are skipped, and
// this test fails a published post or spec page that has `<!--` outside code.
//
// It parses the body the way the site does: Astro's own processor (GFM on by
// default) with the syntax plugins from astro.config.mjs (remark-math and
// remark-directive; keep the two lists in step). It counts `<!--` in the whole
// body and in code and math nodes, and fails when the counts differ, so a form
// the parser does not see as a comment (an unclosed `<!--`, an image alt) is
// still caught. To show the characters in prose, use inline code.

const COMMENT_OPEN = "<!--";
// Nodes whose text the site shows as code or math, never as a comment
const SAFE_NODE_TYPES = new Set(["code", "inlineCode", "math", "inlineMath"]);
const BLOCK_NODE_TYPES = new Set(["code", "math"]);
const root = fileURLToPath(new URL("../../", import.meta.url));

function countCommentOpens(text) {
	return text.split(COMMENT_OPEN).length - 1;
}

// Count `<!--` inside code and math, and collect the line ranges of the blocks
function scanSafeNodes(node, blockLines) {
	let count = 0;
	if (SAFE_NODE_TYPES.has(node.type)) {
		count += countCommentOpens(node.value ?? "");
		if (BLOCK_NODE_TYPES.has(node.type) && node.position) {
			blockLines.push([node.position.start.line, node.position.end.line]);
		}
	}
	for (const child of node.children ?? []) {
		count += scanSafeNodes(child, blockLines);
	}
	return count;
}

/**
 * Reports whether the body has `<!--` outside code (never for a draft post),
 * with the 1-based file lines as a hint. Pass/fail rests on the counts: a line
 * with `<!--` only in inline code is listed too, and a `<!--` in a fence's info
 * string reports no line.
 *
 * @param {string} source
 * @param {{ isPost: boolean, isBit?: boolean }} options
 * @returns {Promise<{ found: boolean, lines: number[] }>}
 */
async function findStrayComments(source, { isPost, isBit = false }) {
	// The syntax check already parses every manuscript. Only parse candidates here.
	if (!source.includes(COMMENT_OPEN)) return { found: false, lines: [] };
	const parsed = await parseMarkdown(source, { isPost });
	if (!parsed) return { found: false, lines: [] };
	const { body, tree, trimmedLines } = parsed;

	const blockLines = [];
	const inSafeNodes = scanSafeNodes(tree, blockLines);
	const markers = isBit ? splitBitThread(tree).markers : [];
	if (countCommentOpens(body) === inSafeNodes + markers.length) {
		return { found: false, lines: [] };
	}
	for (const node of markers) {
		blockLines.push([node.position.start.line, node.position.end.line]);
	}

	const lines = body.split("\n").flatMap((line, i) => {
		const bodyLine = i + 1;
		const inBlock = blockLines.some(
			([start, end]) => bodyLine >= start && bodyLine <= end,
		);
		return line.includes(COMMENT_OPEN) && !inBlock
			? [bodyLine + trimmedLines]
			: [];
	});
	return { found: true, lines };
}

const post = (body, frontmatter = "title: t\npublished: 2026-12-05") =>
	`---\n${frontmatter}\n---\n\n${body}\n`;

test("the detector finds comments outside code in every form", async () => {
	const cases = {
		"own line": "<!-- m -->",
		"inside a paragraph": "text <!-- m --> text",
		"inline over two lines": "text <!-- m\nm --> text",
		"right after a paragraph": "text\n<!-- m -->",
		"text after the comment": "<!-- m --> trailing",
		"in a list": "- item <!-- m -->",
		"in a blockquote": "> quote\n>\n> <!-- m -->",
		"in a div": "<div>\n<!-- m -->\n</div>",
		"in details": "<details>\n<summary>s</summary>\n\n<!-- m -->\n\n</details>",
		"in an admonition": ":::note\n<!-- m -->\n:::",
		"in a GitHub alert": "> [!NOTE]\n> <!-- m -->",
		"in a table cell": "| a | b |\n| --- | --- |\n| <!-- m --> | x |",
		"in a heading": "## Title <!-- m -->",
		"in link text": "[text <!-- m -->](https://example.com/)",
		"in an image alt": "![alt <!-- m -->](x.png)",
		"in a footnote definition": "text[^1]\n\n[^1]: <!-- m -->",
		"in an indented footnote line": "本文[^1]\n\n[^1]: 出典。\n    <!-- m -->",
		"in a footnote paragraph": "text[^1]\n\n[^1]: see\n\n    <!-- m -->",
		"after an admonition with an unclosed fence":
			":::note\nRun:\n```sh\nnpm install\n:::\n\n<!-- m -->\n\nMore text.",
		"on an indented first body line": "    <!-- m -->\n\ntext",
		"after inline math takes a backtick":
			"It costs $3 and the `$` sign, and `<!-- m -->` is HTML.",
		"unclosed at line start": "<!-- m\n\nmore text",
		"unclosed inside a paragraph": "text <!-- m\n\nmore text",
	};
	for (const [name, body] of Object.entries(cases)) {
		const { found } = await findStrayComments(post(body), { isPost: true });
		assert.equal(found, true, name);
	}
});

test("the detector ignores comments inside code and math", async () => {
	const cases = {
		"backtick fence": "```html\n<!-- m -->\n```",
		"tilde fence": "~~~html\n<!-- m -->\n~~~",
		"fence in a list": "- item\n\n  ```html\n  <!-- m -->\n  ```",
		"fence in a blockquote": "> ```html\n> <!-- m -->\n> ```",
		"indented code": "text\n\n    <!-- m -->",
		"indented code in an admonition":
			":::note\n    <!-- m -->\n    <p>x</p>\n:::",
		"inline code": "Write `<!-- m -->` in HTML.",
		"inline code in a footnote": "本文[^1]\n\n[^1]: `<!--` はコメントの開始。",
		"math block": "$$\na <!-- b\n$$",
		"inline math": "Here $a <!-- b$ is math.",
	};
	for (const [name, body] of Object.entries(cases)) {
		const { found } = await findStrayComments(post(body), { isPost: true });
		assert.equal(found, false, name);
	}
});

test("drafts are skipped and everything else is checked", async () => {
	const comment = "<!-- m -->";
	const check = async (source, isPost = true) =>
		(await findStrayComments(source, { isPost })).found;

	assert.equal(await check(post(comment, "title: t\ndraft: true")), false);
	// scripts/new-post.js used to write `draft: false` with a trailing space.
	assert.equal(await check(post(comment, "title: t\ndraft: false ")), true);
	assert.equal(await check(post(comment, "title: t")), true, "no draft key");
	assert.equal(await check(`${comment}\n`), true, "no frontmatter");
	assert.equal(
		await check(post(comment, "title: t\ndraft: true"), false),
		true,
		"spec pages have no draft field",
	);
});

test("reported lines are file lines outside code blocks", async () => {
	assert.deepEqual(
		await findStrayComments("---\ntitle: t\n---\n\ntext\n<!-- m -->\n", {
			isPost: true,
		}),
		{ found: true, lines: [6] },
	);
	assert.deepEqual(
		await findStrayComments(
			"---\ntitle: t\n---\n\n```html\n<!-- code -->\n```\n<!-- m -->\n",
			{ isPost: true },
		),
		{ found: true, lines: [8] },
	);
});

test("only Bits may use standalone thread markers", async () => {
	const source = post("First\n\n<!-- thread -->\n\nSecond");
	const bit = { isPost: true, isBit: true };
	assert.equal((await findStrayComments(source, bit)).found, false);
	assert.equal((await findStrayComments(source, { isPost: true })).found, true);
	for (const invalid of [
		"<!-- note -->",
		"> <!-- thread -->",
		"text <!-- thread -->",
	]) {
		const result = await findStrayComments(`${source}\n${invalid}`, bit);
		assert.deepEqual(result, { found: true, lines: [12] });
	}
});

test("published content has no stray HTML comments outside code", async () => {
	const collections = [
		{ dir: "src/content/posts", isPost: true },
		{ dir: "src/content/bits", isPost: true, isBit: true },
		{ dir: "src/content/spec", isPost: false },
	];
	const problems = [];
	for (const { dir, isPost, isBit } of collections) {
		const files = globSync("**/*.{md,mdx}", { cwd: join(root, dir) });
		// A blog can have zero posts, but the scan must still find its pages.
		if (!isPost)
			assert.ok(files.includes("about.md") && files.includes("privacy.md"));
		for (const file of files) {
			const path = join(root, dir, file);
			const { found, lines } = await findStrayComments(
				readFileSync(path, "utf8"),
				{ isPost, isBit },
			);
			if (found) {
				const at = lines.length > 0 ? lines.join(", ") : "line unknown";
				problems.push(`${relative(root, path)}: ${at}`);
			}
		}
	}
	assert.deepEqual(
		problems,
		[],
		"HTML comments in published content ship in the page source and show as " +
			"text in rss.xml and post cards. Delete drafting notes before removing " +
			"`draft: true`, and show `<!--` in prose as inline code.",
	);
});
