import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import remarkDirective from "remark-directive";
import remarkMath from "remark-math";
import remarkSectionize from "remark-sectionize";
import {
	parseDirectiveNode,
	remarkNumericSuffixes,
} from "../../src/plugins/remark-directive-rehype.js";
import { remarkExcerpt } from "../../src/plugins/remark-excerpt.js";
import { renderFeedContent } from "../../src/utils/rss-content.mjs";

const processor = await createMarkdownProcessor({
	syntaxHighlight: false,
	remarkPlugins: [
		remarkMath,
		remarkDirective,
		remarkNumericSuffixes,
		remarkExcerpt,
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

test("times remain intact in excerpts as well as HTML", async () => {
	const intro = "10:15:30 UTC+09:00 — localhost:4321";
	const { code, metadata } = await processor.render(intro);
	assert.equal(metadata.frontmatter.excerpt, intro);
	assert.equal(code, `<p>${intro}</p>`);
});

test("timelines keep the author's order, times and paragraphs in articles and feeds", async () => {
	const source = [
		":::timeline",
		"- **10:15** Verify",
		"",
		"  Check the request at 10:15:30 (UTC+09:00).",
		"",
		"- **10:00** Start",
		":::",
		"",
		"After",
	].join("\n");
	for (const [lang, label] of [
		["ja", "タイムライン"],
		["en", "Timeline"],
	]) {
		const { code } = await processor.render(source, { frontmatter: { lang } });
		assert.ok(
			code.includes(
				`<ul class="article-timeline" role="list" aria-label="${label}">`,
			),
		);
		const feed = renderFeedContent(source, { locale: lang });
		assert.match(feed, /^<ul>/);
		for (const html of [code, feed]) {
			assert.match(
				html,
				/<strong>10:15<\/strong> Verify.*<p>Check the request at 10:15:30 \(UTC\+09:00\).<\/p>.*<strong>10:00<\/strong> Start.*<\/ul>\s*<p>After<\/p>/s,
			);
			assert.doesNotMatch(html, /:::|<\d/);
		}
	}
});

test("nested directives and literal examples retain their own meaning", async () => {
	const timeline = ":::timeline\n- Start\n- Finish\n:::";
	const nested = `::::steps\n1. Events\n\n   ${timeline.replaceAll("\n", "\n   ")}\n::::`;
	const { code } = await processor.render(nested);
	assert.match(
		code,
		/<ol class="article-steps".*<ul class="article-timeline".*<\/ul>.*<\/ol>/s,
	);
	assert.match(
		renderFeedContent(nested),
		/<ol>.*<ul>.*<li>Finish<\/li>.*<\/ul>.*<\/ol>/s,
	);
	for (const fence of ["~~~", "$$"]) {
		const literal = `${fence}\n${timeline}\n${fence}`;
		assert.doesNotMatch(
			(await processor.render(literal)).code,
			/article-timeline/,
		);
		assert.match(renderFeedContent(literal), /:::timeline/);
	}
});
