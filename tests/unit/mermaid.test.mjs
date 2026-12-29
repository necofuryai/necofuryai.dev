import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import remarkMath from "remark-math";
import remarkSectionize from "remark-sectionize";
import { remarkBitThread } from "../../src/plugins/remark-bit-thread.js";
import {
	parseDirectiveNode,
	remarkBlockDirectives,
} from "../../src/plugins/remark-directive-rehype.js";
import { remarkMermaid } from "../../src/plugins/remark-mermaid.mjs";
import { renderMermaid } from "../../src/utils/diagrams/mermaid.mjs";

const processor = await createMarkdownProcessor({
	syntaxHighlight: false,
	remarkPlugins: [
		remarkMath,
		remarkBlockDirectives,
		remarkBitThread,
		remarkSectionize,
		parseDirectiveNode,
		remarkMermaid,
	],
});

const fence = (source) => `~~~mermaid\n${source}\n~~~`;
const flow = [
	"flowchart LR",
	"    accTitle: 公開 <b> & 確認",
	"    accDescr {",
	"        原稿を確認し、",
	"        記事を公開します。",
	"    }",
	"    A[原稿] --> B[公開]",
].join("\n");

test("Mermaid figures have escaped captions, alternative text and a single unindexed source", async () => {
	const { code, metadata } = await processor.render(fence(flow), {
		fileURL: new URL("file:///src/content/posts/example.md"),
	});
	assert.deepEqual(metadata.localImagePaths, []);
	assert.deepEqual(metadata.remoteImagePaths, []);
	assert.equal(
		code.match(/alt="原稿を確認し、 記事を公開します。"/g)?.length,
		2,
	);
	assert.match(code, /<figcaption>公開 .*確認<\/figcaption>/);
	assert.doesNotMatch(code, /<b>|<svg|<script|<iframe|data-feed-image/);
	assert.match(
		code,
		/<details data-pagefind-ignore=""><summary>Mermaid のソース<\/summary>/,
	);
	assert.equal(code.match(/class="language-mermaid"/g)?.length, 1);
	assert.match(code, /A\[原稿\] --> B\[公開\]/);
});

test("light and dark diagrams have equal dimensions and independent SVG image documents", async () => {
	for (const source of [
		flow,
		"sequenceDiagram\n    A->>B: Request\n    B-->>A: Response",
		"classDiagram\n    Animal <|-- Cat",
		"erDiagram\n    USER ||--o{ POST : writes",
		'flowchart LR\n    A["url(test)"] --> B',
	]) {
		const { light, dark, error } = await renderMermaid(source);
		assert.equal(error, undefined, source);
		assert.equal(light.width, dark.width);
		assert.equal(light.height, dark.height);
		assert.notEqual(light.src, dark.src);
		for (const { src, width, height } of [light, dark]) {
			assert.ok(width > 0 && height > 0);
			assert.match(src, /^data:image\/svg\+xml;base64,/);
			const svg = Buffer.from(src.split(",")[1], "base64").toString();
			assert.ok(
				svg.startsWith(`<svg width="${width * 3}" height="${height * 3}"`),
			);
			assert.match(svg, /viewBox="/);
			assert.doesNotMatch(svg, /<foreignObject|<script|<image|<a\b/i);
			if (source === flow) assert.match(svg, />原稿</);
		}
	}
});

test("multiple diagrams stay inside their Bit parts and keep the manuscript language", async () => {
	const source = [
		fence("graph TD\n accTitle: Start\n A-->B"),
		"<!-- thread -->",
		fence("graph TD\nA-->B"),
	].join("\n\n");
	const { code, metadata } = await processor.render(source, {
		fileURL: new URL("file:///src/content/bits/en/entry.md"),
	});
	assert.equal(metadata.frontmatter.threadCount, 2);
	assert.equal(code.match(/<summary>Mermaid source<\/summary>/g)?.length, 2);
	assert.match(
		code,
		/data-bit-part="1".*alt="Start".*data-bit-part="2".*alt="Mermaid diagram"/s,
	);
});

test("a diagram in a step renders while tabbed, fenced and math examples remain code", async () => {
	const diagram = fence("graph TD\nA-->B");
	const step = `:::steps\n1. Inspect\n\n   ${diagram.replaceAll("\n", "\n   ")}\n:::`;
	assert.match(
		(await processor.render(step)).code,
		/<li>.*class="mermaid-diagram"/s,
	);
	for (const source of [
		`~~~~md\n${diagram}\n~~~~`,
		`$$\n${diagram}\n$$`,
		`:::code-group\n${diagram.replace("mermaid", "mermaid [Diagram]")}\n\n~~~sh [Shell]\necho 1\n~~~\n:::`,
	]) {
		const { code } = await processor.render(source);
		assert.doesNotMatch(code, /mermaid-diagram|<img/);
		assert.match(code, /graph TD/);
	}
});

test("invalid diagrams and external links fall back to escaped code without losing later content", async () => {
	for (const source of [
		"flowchart TD\n A[Unfinished",
		"not a diagram <script>alert(1)</script>",
		'graph TD\n A-->B\n click A "https://example.org/"',
		'graph TD\n A@{img: "https://example.org/node.png"} --> B',
	]) {
		const { code } = await processor.render(`${fence(source)}\n\nAfter`);
		assert.doesNotMatch(code, /mermaid-diagram|<img|<script|<a\b/);
		assert.match(
			code,
			/<pre><code class="language-mermaid">.+<\/pre>\s*<p>After<\/p>/s,
		);
	}
});
