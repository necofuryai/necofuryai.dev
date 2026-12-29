import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import remarkDirective from "remark-directive";
import remarkMath from "remark-math";
import remarkSectionize from "remark-sectionize";
import { rehypeFeedImages } from "../../src/plugins/rehype-feed-images.mjs";
import {
	parseDirectiveNode,
	remarkNumericSuffixes,
} from "../../src/plugins/remark-directive-rehype.js";
import {
	feedImageSources,
	renderFeedContent,
} from "../../src/utils/rss-content.mjs";

const processor = await createMarkdownProcessor({
	syntaxHighlight: false,
	remarkPlugins: [
		remarkMath,
		remarkDirective,
		remarkNumericSuffixes,
		remarkSectionize,
		parseDirectiveNode,
	],
	rehypePlugins: [rehypeFeedImages],
});
const postUrl = new URL("https://necofuryai.dev/en/posts/custom/slug/");
const figure =
	':::figure[図1　10:00 の結果]\n\n![緑のチェック](./ok.png "詳細")\n\n:::';

test("only an explicit figure adds a caption and the image retains its own alt and title", async () => {
	const input = `${figure}\n\n![ordinary](./ok.png)\n\nAfter`;
	const { code } = await processor.render(input);
	assert.match(
		code,
		/<figure class="article-figure"><img src="\.\/ok.png" alt="緑のチェック" title="詳細"><figcaption>図1　10:00 の結果<\/figcaption><\/figure>/,
	);
	assert.match(
		code,
		/<p><img src="\.\/ok.png" alt="ordinary"><\/p>\s*<p>After<\/p>/,
	);
	const html = renderFeedContent(input, {
		postUrl,
		images: new Map([["./ok.png", "/_astro/ok.hash.webp"]]),
	});
	assert.match(
		html,
		/<figure>.*<img src="https:\/\/necofuryai.dev\/_astro\/ok.hash.webp" alt="緑のチェック" title="詳細".*<figcaption>図1　10:00 の結果<\/figcaption>.*<\/figure>/s,
	);
	assert.equal(html.match(/<figcaption>/g)?.length, 1);
	assert.doesNotMatch(html, /:::|data-feed-image/);
});

test("captions are text in the article and feed, including inside a step", async () => {
	const source =
		"::::steps\n1. Verify\n\n   :::figure[Before <b> & after]\n   ![Ok][pic]\n   :::\n::::\n\n[pic]: /ok.png";
	for (const html of [
		(await processor.render(source)).code,
		renderFeedContent(source, { postUrl }),
	]) {
		assert.match(
			html,
			/<ol.*<li>.*<figure.*alt="Ok".*<figcaption>Before .*after<\/figcaption>.*<\/li>/s,
		);
		assert.doesNotMatch(html, /<b>|:::/);
	}
	assert.match(
		renderFeedContent(source, { postUrl }),
		/src="https:\/\/necofuryai.dev\/ok.png"/,
	);
});

test("Astro collects relative and reference images, including spaces, without changing remote sources", async () => {
	const source = [
		figure,
		":::figure[説明]\n![説明用の図][id]\n:::",
		"![Other](./ok.png)",
		"![remote](https://example.org/x.jpg)",
		"[id]: <./写真 1.jpg>",
	].join("\n\n");
	const { metadata, code } = await processor.render(source, {
		fileURL: new URL("file:///articles/example.md"),
	});
	assert.deepEqual(metadata.localImagePaths, ["./ok.png", "./写真 1.jpg"]);
	assert.equal(code.match(/__ASTRO_IMAGE_/g)?.length, 3);
	assert.equal(code.match(/data-feed-image/g)?.length, 3);
	const images = feedImageSources(
		'<img src="/unrelated.png"><img data-feed-image="1" src="/_astro/b.webp"><img data-feed-image="0" src="/_astro/a.webp">',
		metadata.localImagePaths,
	);
	const html = renderFeedContent(source, { postUrl, images });
	assert.deepEqual(
		Array.from(html.matchAll(/<img src="([^"]+)"/g), (m) => m[1]),
		[
			"https://necofuryai.dev/_astro/a.webp",
			"https://necofuryai.dev/_astro/b.webp",
			"https://necofuryai.dev/_astro/a.webp",
			"https://example.org/x.jpg",
		],
	);
});

test("figure examples in code, math and HTML stay literal", async () => {
	for (const [open, close] of [
		["~~~md", "~~~"],
		["$$", "$$"],
		["<pre>", "</pre>"],
		["<!--", "-->"],
	]) {
		const source = `${open}\n${figure}\n${close}`;
		for (const html of [
			(await processor.render(source)).code,
			renderFeedContent(source),
		]) {
			assert.match(html, /:::figure/);
			assert.doesNotMatch(html, /<figure[ >]/);
		}
	}
});
