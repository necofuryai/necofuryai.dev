import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import remarkMath from "remark-math";
import remarkSectionize from "remark-sectionize";
import { rehypeFeedImages } from "../../src/plugins/rehype-feed-images.mjs";
import {
	parseDirectiveNode,
	remarkBlockDirectives,
} from "../../src/plugins/remark-directive-rehype.js";
import {
	feedImageSources,
	renderFeedContent,
} from "../../src/utils/markdown/rss-content.mjs";

const processor = await createMarkdownProcessor({
	syntaxHighlight: false,
	remarkPlugins: [
		remarkMath,
		remarkBlockDirectives,
		remarkSectionize,
		parseDirectiveNode,
	],
	rehypePlugins: [rehypeFeedImages],
});
const postUrl = new URL("https://necofuryai.dev/en/posts/custom/slug/");
const figure =
	':::figure[図1　10:00 の結果]\n\n![緑のチェック](./ok.png "詳細")\n\n:::';

test("colons remain literal in ordinary and reference image alt text", async () => {
	const input =
		":::figure[10:15 の結果]\n![10:15 のチェック](./ok.png)\n:::\n\n![pnpm check:unit][id]\n\n[id]: ./test.png";
	const { code } = await processor.render(input);
	for (const html of [code, renderFeedContent(input)]) {
		assert.match(html, /alt="10:15 のチェック"/);
		assert.match(html, /alt="pnpm check:unit"/);
	}
});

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
		images: new Map([["./ok.png", "/_astro/ok.hash.avif"]]),
	});
	assert.match(
		html,
		/<figure>.*<img src="https:\/\/necofuryai.dev\/_astro\/ok.hash.avif" alt="緑のチェック" title="詳細".*<figcaption>図1　10:00 の結果<\/figcaption>.*<\/figure>/s,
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

test("Astro requests AVIF only for local raster images and tracks SVGs for RSS", async () => {
	const source = [
		"![photo](./photo.png)",
		"![diagram](./diagram.svg)",
		"![public](/public.jpg)",
		"![remote](https://example.org/remote.jpg)",
	].join("\n\n");
	const { code } = await processor.render(source, {
		fileURL: new URL("file:///articles/example.md"),
	});
	const tags = code.match(/<img [^>]+>/g);
	assert.equal(tags?.length, 4);
	assert.match(tags[0], /__ASTRO_IMAGE_.*format.*avif/);
	assert.match(tags[1], /data-feed-image/);
	for (const tag of tags.slice(1)) assert.doesNotMatch(tag, /format|avif/);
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
		'<img src="/unrelated.png"><img data-feed-image="1" src="/_astro/b.avif"><img data-feed-image="0" src="/_astro/a.avif">',
		metadata.localImagePaths,
	);
	const html = renderFeedContent(source, { postUrl, images });
	assert.deepEqual(
		Array.from(html.matchAll(/<img src="([^"]+)"/g), (m) => m[1]),
		[
			"https://necofuryai.dev/_astro/a.avif",
			"https://necofuryai.dev/_astro/b.avif",
			"https://necofuryai.dev/_astro/a.avif",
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

const grid = [
	"::::image-grid",
	"![First](./first.png)",
	"![Second][second]",
	"",
	figure,
	"",
	"![Last](./last.jpg)",
	"::::",
	"",
	"[second]: ./second.png",
].join("\n");

test("grids accept mixed figures, adjacent images and references in manuscript order", async () => {
	const { code, metadata } = await processor.render(grid, {
		fileURL: new URL("file:///posts/demo.md"),
	});
	assert.match(
		code,
		/^<div class="article-image-grid"><figure class="article-figure">/,
	);
	assert.equal(code.match(/<figure /g)?.length, 4);
	assert.equal(code.match(/<figcaption>/g)?.length, 1);
	assert.deepEqual(metadata.localImagePaths, [
		"./first.png",
		"./second.png",
		"./ok.png",
		"./last.jpg",
	]);
	assert.equal(code.match(/data-feed-image/g)?.length, 4);
	const html = renderFeedContent(grid, {
		postUrl,
		images: new Map(
			metadata.localImagePaths.map((src, i) => [src, `/_astro/img-${i}.avif`]),
		),
	});
	assert.deepEqual(
		Array.from(html.matchAll(/<img src="([^"]+)"/g), (m) => m[1]),
		[0, 1, 2, 3].map((i) => `https://necofuryai.dev/_astro/img-${i}.avif`),
	);
	assert.match(
		html,
		/alt="緑のチェック".*<figcaption>図1　10:00 の結果<\/figcaption>.*alt="Last"/s,
	);
	assert.doesNotMatch(html, /:::|article-image-grid|data-feed-image/);
});

test("invalid grids preserve their content in drafts and fenced examples stay literal", async () => {
	const { code } = await processor.render(
		":::image-grid\n![First](./first.png)\n\nExtra text\n:::",
	);
	assert.doesNotMatch(code, /article-image-grid/);
	assert.match(code, /alt="First".*Extra text/s);
	for (const fence of ["~~~", "$$"]) {
		const example = `${fence}\n:::image-grid\n![First](./first.png)\n:::\n${fence}`;
		assert.doesNotMatch(
			(await processor.render(example)).code,
			/article-image-grid/,
		);
		assert.match(renderFeedContent(example), /:::image-grid/);
	}
});
