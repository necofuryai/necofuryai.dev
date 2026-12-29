import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import remarkDirective from "remark-directive";
import remarkMath from "remark-math";
import remarkSectionize from "remark-sectionize";
import { parseDirectiveNode } from "../../src/plugins/remark-directive-rehype.js";
import { renderFeedContent } from "../../src/utils/rss-content.mjs";

const processor = await createMarkdownProcessor({
	syntaxHighlight: false,
	remarkPlugins: [
		remarkMath,
		remarkDirective,
		remarkSectionize,
		parseDirectiveNode,
	],
});

const steps = [
	"::::steps",
	"3. **Build**",
	"",
	"   ~~~sh",
	"   pnpm build",
	"   ~~~",
	"",
	"4. **Read**",
	"",
	'   ::github{repo="owner/project"}',
	"",
	"   - Nested detail",
	"::::",
].join("\n");

test("steps retain standard list semantics, code, nested content and the following paragraph", async () => {
	for (const [lang, label] of [
		["ja", "手順"],
		["en", "Steps"],
	]) {
		const { code, metadata } = await processor.render(
			`## Demo\n\n${steps}\n\nAfter`,
			{ frontmatter: { lang } },
		);
		assert.ok(
			code.includes(
				`<ol start="3" class="article-steps" role="list" aria-label="${label}">`,
			),
			code,
		);
		assert.match(
			code,
			/<strong>Build<\/strong>.*<code class="language-sh">pnpm build/s,
		);
		assert.match(
			code,
			/<github-card data-card="0">owner\/project<\/github-card>/,
		);
		assert.deepEqual(metadata.frontmatter.githubRepos, ["owner/project"]);
		assert.match(
			code,
			/<ul>\s*<li>Nested detail<\/li>.*<\/ol>\s*<p>After<\/p>/s,
		);
	}
});

test("RSS keeps ordered steps and the original starting number without presentation markup", () => {
	const html = renderFeedContent(`${steps}\n\nAfter`);
	assert.match(
		html,
		/<ol start="3">.*<strong>Build<\/strong>.*<pre><code>pnpm build/s,
	);
	assert.match(
		html,
		/<a href="https:\/\/github.com\/owner\/project">owner\/project<\/a>/,
	);
	assert.match(html, /<ul>\s*<li>Nested detail<\/li>.*<\/ol>\s*<p>After<\/p>/s);
	assert.doesNotMatch(html, /:::|article-steps|aria-label/);
});

test("invalid steps preserve draft content without applying arbitrary attributes", async () => {
	for (const text of [
		":::steps\n- Item\n:::",
		":::steps\n1. Item",
		":::steps\n## Heading\n1. Item\n:::",
		':::steps{onclick="bad()"}\n1. Item\n:::',
	]) {
		const { code } = await processor.render(text);
		assert.match(code, /<li>Item<\/li>/);
		assert.doesNotMatch(code, /article-steps|onclick|<steps/);
	}
});

test("steps in code, math and literal HTML examples do not create styled lists", async () => {
	for (const source of [
		"```md\n:::steps\n1. Example\n:::\n```",
		"$$\n:::steps\n1. Example\n:::\n$$",
		"<pre>\n:::steps\n1. Example\n:::\n</pre>",
	]) {
		const { code } = await processor.render(source);
		assert.doesNotMatch(code, /article-steps/);
		const html = renderFeedContent(source);
		assert.match(html, /:::steps/);
		assert.doesNotMatch(html, /<ol>/);
	}
});
