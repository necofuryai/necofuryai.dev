import assert from "node:assert/strict";
import { test } from "node:test";
import { getDiagram } from "../../src/utils/diagrams/registry.ts";
import { renderFeedContent } from "../../src/utils/rss-content.mjs";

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

test("renders admonition directives as blockquotes without raw markers", () => {
	const html = renderFeedContent(":::note\n中身のテキスト\n:::\n", {});
	assert.match(html, /<blockquote>/);
	assert.match(html, /<strong>NOTE<\/strong>/);
	assert.match(html, /中身のテキスト/);
	assert.doesNotMatch(html, /:::/);
});

const diagram = '::diagram{id="pipeline-timeline"}';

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
