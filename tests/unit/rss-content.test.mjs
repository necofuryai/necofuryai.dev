import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import remarkDirective from "remark-directive";
import remarkMath from "remark-math";
import { remarkBitThread } from "../../src/plugins/remark-bit-thread.js";
import { getDiagram } from "../../src/utils/diagrams/registry.ts";
import {
	renderFeedContent,
	stripInvalidXmlChars,
} from "../../src/utils/markdown/rss-content.mjs";

const bitProcessor = await createMarkdownProcessor({
	syntaxHighlight: false,
	remarkPlugins: [remarkMath, remarkBitThread, remarkDirective],
});

test("feed descriptions and content strip terminal controls but preserve line breaks", () => {
	const excerpt = "ログ\u001b[0m\n次の行\t✓";
	assert.equal(stripInvalidXmlChars(excerpt), "ログ[0m\n次の行\t✓");
	assert.equal(renderFeedContent(excerpt).includes("\u001b"), false);
});

test("feed filtering keeps XML whitespace and Unicode separators", () => {
	assert.equal(
		stripInvalidXmlChars("\t\n\v\f\r\u007f\u0080\u009f\u2028\u2029"),
		"\t\n\r\u2028\u2029",
	);
});

test("feed filtering strips noncharacters only in the BMP", () => {
	assert.equal(
		stripInvalidXmlChars("\ufdd0\ufdef\ufffe\uffff\u{1fffe}"),
		"\u{1fffe}",
	);
});

async function renderBit(markdown, options) {
	const { metadata } = await bitProcessor.render(markdown.trim(), {
		fileURL: new URL("../../src/content/bits/thread.md", import.meta.url),
	});
	return renderFeedContent(markdown, {
		...options,
		threadMarkerLines: metadata.frontmatter.threadMarkerLines,
	});
}

test("a Bit keeps all parts and resolves references across thread boundaries", async () => {
	const markdown = [
		"",
		"First [link][ref]",
		"<!-- thread -->",
		"## Second",
		"",
		"  <!-- thread -->  ",
		"",
		"Last",
		"",
		"[ref]: https://example.com/",
	].join("\r\n");
	const html = await renderBit(markdown);
	assert.match(html, /First <a href="https:\/\/example\.com\/">link<\/a>/);
	assert.match(
		html,
		/<\/p>\s*<hr\s*\/?>\s*<h2>Second<\/h2>\s*<hr\s*\/?>\s*<p>Last<\/p>/,
	);
	assert.doesNotMatch(html, /thread/);
	assert.doesNotMatch(renderFeedContent(markdown), /<hr/);
});

test("only top-level Bit markers become rules, including next to code and math", async () => {
	const marker = "<!-- thread -->";
	const html = await renderBit(
		[
			`~~~md\n${marker}\n~~~`,
			`    ${marker}`,
			`$$\n${marker}\n$$`,
			marker,
			`See \`${marker}\` and $${marker}$`,
			`> ${marker}`,
			`:::note\n${marker}\n:::`,
		].join("\n\n"),
	);
	assert.equal(html.match(/<hr\b/g)?.length, 1);
	assert.equal(html.match(/&lt;!-- thread --&gt;/g)?.length, 7);
	assert.match(html, /\$\$\n&lt;!-- thread --&gt;\n\$\$<\/p>\s*<hr/);
	assert.match(html, /<code>&lt;!-- thread --&gt;<\/code>/);
});

test("adds sponsored rel and target to sponsored-domain links", () => {
	const html = renderFeedContent(
		"[招待リンク](https://app.usespeak.com/jp-ja/i/LGZDMD)",
		{ promotion: true },
	);
	assert.match(html, /<a[^>]*rel="sponsored nofollow noopener"[^>]*>/);
	assert.match(html, /<a[^>]*target="_blank"[^>]*>/);
});

test("leaves other external links without rel", () => {
	const html = renderFeedContent("[example](https://example.com/)", {});
	assert.match(html, /<a[^>]*href="https:\/\/example\.com\/"[^>]*>/);
	assert.doesNotMatch(html, /rel=/);
});

const codeGroup = [
	":::code-group",
	'~~~sh [AWS CLI & <img>] title="run.sh"',
	"echo '<test>'",
	"~~~",
	"```js [JavaScript]",
	"console.log(1)",
	"```",
	":::",
].join("\n");

test("RSS labels every grouped fence in order and leaves ordinary fences alone", async () => {
	const html = await renderBit(
		`${codeGroup}\n\n<!-- thread -->\n\n~~~sh [ordinary]\nplain\n~~~`,
		{ locale: "en", promotion: true },
	);
	assert.match(html, /promotional referral links/);
	assert.match(html, /本記事はプロモーション/);
	assert.match(
		html,
		/<strong>AWS CLI &amp; &lt;img&gt;<\/strong>.*?&lt;test&gt;.*?<strong>JavaScript<\/strong>.*?console\.log\(1\).*?<hr.*?plain/s,
	);
	assert.equal(html.match(/<pre>/g)?.length, 3);
	assert.doesNotMatch(html, /<img|ordinary|:::|run\.sh|role="tab/);
});

test("RSS preserves code group syntax inside examples and math", () => {
	for (const fence of ["~~~~", "$$"]) {
		const html = renderFeedContent(`${fence}\n${codeGroup}\n${fence}`);
		assert.match(html, /:::code-group/);
		assert.doesNotMatch(html, /<strong>/);
	}
});

test("GitHub directives become plain links in RSS, including in quoted Bit threads", async () => {
	const card = '::github{repo="Acme/Example"}';
	const html = await renderBit(`> ${card}\n\n<!-- thread -->\n\n${card}`, {
		promotion: true,
	});
	assert.equal(
		html.match(
			/<a href="https:\/\/github.com\/Acme\/Example">Acme\/Example<\/a>/g,
		)?.length,
		2,
	);
	assert.match(html, /本記事はプロモーション.*<blockquote>.*<hr/s);
	assert.doesNotMatch(html, /::github|api\.github\.com|<script|github-card/);
	for (const example of [
		`~~~md\n${card}\n~~~`,
		`$$\n${card}\n$$`,
		`    ${card}`,
		`<pre>\n${card}\n</pre>`,
		`<!--\n${card}\n-->`,
		`Text ${card}`,
		'::github{repo="org/bad?query"}',
	]) {
		const text = renderFeedContent(example);
		assert.match(text, /::github/);
		assert.doesNotMatch(text, /<a href=/);
	}
});

test("renders admonition directives as blockquotes without raw markers", () => {
	const html = renderFeedContent(":::note\n中身のテキスト\n:::\n", {});
	assert.match(html, /<blockquote>/);
	assert.match(html, /<strong>NOTE<\/strong>/);
	assert.match(html, /中身のテキスト/);
	assert.doesNotMatch(html, /:::/);
});

const mermaid = [
	"```mermaid",
	"flowchart LR",
	"    accTitle: Build & <b>test</b>",
	"    accDescr: Check <script>before</script> release",
	"    A[Build] --> B[Publish]",
	"```",
].join("\n");

test("Mermaid feeds preserve escaped labels and source with a localized link", () => {
	for (const [locale, label] of [
		["ja", "サイトで図を見る"],
		["en", "View the diagram on the site"],
	]) {
		const postUrl = new URL(
			`https://necofuryai.dev/${locale === "en" ? "en/" : ""}posts/example/`,
		);
		const html = renderFeedContent(mermaid, { locale, postUrl });
		assert.match(
			html,
			/<strong>Build &amp; &lt;b&gt;test&lt;\/b&gt;<\/strong>/,
		);
		assert.match(html, /Check &lt;script&gt;before&lt;\/script&gt; release/);
		assert.ok(html.includes(`<a href="${postUrl.href}">${label}</a>`));
		assert.match(
			html,
			/<pre><code>flowchart LR.*A\[Build\] --&gt; B\[Publish\]/s,
		);
		assert.doesNotMatch(html, /<script|<svg|<img|data:image|<details/);
	}
});

test("Mermaid in a promoted Bit keeps one disclosure and the thread boundary", async () => {
	const postUrl = new URL("https://necofuryai.dev/bits/example/");
	const html = await renderBit(
		"First\n\n<!-- thread -->\n\n~~~mermaid\ngraph TD\nA-->B\n~~~",
		{
			postUrl,
			promotion: true,
		},
	);
	assert.equal(html.match(/プロモーション/g)?.length, 1);
	assert.match(
		html,
		/First.*<hr.*<strong>Mermaid<\/strong>.*サイトで図を見る.*<pre>/s,
	);
	assert.ok(html.includes(postUrl.href));
});

test("Mermaid examples in tabs, math, comments and larger fences do not get diagram links", () => {
	const postUrl = new URL("https://necofuryai.dev/posts/example/");
	for (const source of [
		`:::code-group\n${mermaid.replace("mermaid", "mermaid [Example]")}\n\n~~~txt [Other]\nSecond\n~~~\n:::`,
		`~~~~md\n${mermaid}\n~~~~`,
		`$$\n${mermaid}\n$$`,
		`<!--\n${mermaid}\n-->`,
		`<pre>\n${mermaid}\n</pre>`,
	]) {
		const html = renderFeedContent(source, { postUrl });
		assert.match(html, /flowchart LR/);
		assert.doesNotMatch(html, /サイトで図を見る|<a |<script/);
	}
});

test("a labeled comment with a Mermaid example does not link to a missing diagram", () => {
	const postUrl = new URL("https://necofuryai.dev/posts/example/");
	const source =
		"<!-- Mermaid example\n~~~mermaid\nsequenceDiagram\nA->>B: Ping\n~~~\n-->\n\nAfter";
	const html = renderFeedContent(source, { postUrl });
	assert.doesNotMatch(html, /サイトで図を見る|<a /);
	assert.match(html, /<p>After<\/p>/);
});

const diagram = '::diagram{id="pipeline-timeline"}';

test("a promoted Bit includes one disclosure and keeps diagrams and sponsored links", async () => {
	const postUrl = new URL("https://necofuryai.dev/en/bits/thread/");
	const html = await renderBit(
		`${diagram}\n\n<!-- thread -->\n\n[invite](https://app.usespeak.com/)`,
		{ locale: "en", promotion: true, postUrl },
	);
	assert.equal(html.match(/This post contains promotional/g)?.length, 1);
	assert.equal(html.match(/本記事はプロモーション/g)?.length, 1);
	assert.ok(html.includes(`href="${postUrl.href}"`));
	assert.match(
		html,
		/<hr[^>]*>\s*<p><a [^>]*rel="sponsored nofollow noopener"/,
	);
});

test("diagrams render a localized summary and an absolute link to the post", () => {
	for (const [locale, prefix, label] of [
		["ja", "", "記事で図解を操作する"],
		["en", "/en", "Explore the interactive diagram in the article"],
	]) {
		const postUrl = new URL(`https://necofuryai.dev${prefix}/posts/ci/`);
		const html = renderFeedContent(`Before\n${diagram}\nAfter`, {
			locale,
			postUrl,
		});
		const { title, summary } = getDiagram("pipeline-timeline", locale);
		assert.ok(html.includes(`<strong>${title}</strong>`));
		assert.ok(html.includes(summary));
		assert.ok(html.includes(`<a href="${postUrl.href}">${label}</a>`));
		assert.match(html, /^<p>Before<\/p>\n<p>/);
		assert.match(html, /<\/p>\n<p>After<\/p>\n$/);
		assert.doesNotMatch(html, /::diagram|<script/);
	}
});

test("diagrams work in admonitions, lists and quotes without losing the promotion notice", () => {
	const html = renderFeedContent(
		`:::note\n::diagram{id='pipeline-timeline'}\n:::\n\n- ::diagram{id=pipeline-timeline}\n\n> ${diagram}`,
		{ promotion: true },
	);
	const { title } = getDiagram("pipeline-timeline", "ja");
	assert.equal(html.split(`<strong>${title}</strong>`).length - 1, 3);
	assert.match(html, /^<p>本記事はプロモーション/);
	assert.match(html, /<blockquote><p><strong>NOTE<\/strong><\/p>/);
	assert.match(html, /<li>\s*<p><strong>/);
	assert.match(html, /<blockquote>\s*<p><strong>/);
	assert.doesNotMatch(html, /::diagram|<a /);
});

test("diagram examples stay literal in code, math and prose", () => {
	for (const source of [
		`\`\`\`md\n${diagram}\n\`\`\``,
		`~~~\n${diagram}\n~~~`,
		`$$\n${diagram}\n$$`,
		`> $$\n> ${diagram}\n> $$`,
		`    ${diagram}`,
		`\`${diagram}\``,
		`Use ${diagram}`,
		`${diagram} here`,
	]) {
		const html = renderFeedContent(source);
		assert.ok(html.includes(diagram), source);
		assert.doesNotMatch(html, /<strong>/);
	}
});

test("diagram attributes cannot choose HTML, URLs or unregistered components", () => {
	for (const source of [
		'::diagram{id="unknown"}',
		'::diagram{id="https://example.com/"}',
		'::diagram{id="pipeline-timeline" href="https://example.com/"}',
		'::diagram{id="pipeline-timeline" title="<script>bad()</script>"}',
	]) {
		const html = renderFeedContent(source, {
			postUrl: new URL("https://necofuryai.dev/posts/ci/"),
		});
		assert.doesNotMatch(html, /<a |<strong>|<script/);
	}
});

test("prepends promotion notice only when promotion is true", () => {
	const notice = "本記事はプロモーション (紹介リンク) を含みます";
	const promoted = renderFeedContent("本文", { promotion: true });
	const plain = renderFeedContent("本文", {});
	assert.ok(promoted.startsWith(`<p>${notice}</p>`));
	assert.ok(!plain.includes(notice));
});

test("English feeds preserve the Japanese promotion disclosure and explain it in English", () => {
	const promoted = renderFeedContent("Text", { locale: "en", promotion: true });
	assert.match(
		promoted,
		/^<p>This post contains promotional referral links\.<\/p>/,
	);
	assert.ok(
		promoted.includes("本記事はプロモーション (紹介リンク) を含みます"),
	);
	assert.doesNotMatch(
		renderFeedContent("Text", { locale: "en" }),
		/promotion|プロモーション/,
	);
});
