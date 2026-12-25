import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";

test("inline HTML and KaTeX preserve the surrounding Markdown", async () => {
	const processor = await createMarkdownProcessor({
		syntaxHighlight: false,
		remarkPlugins: [remarkMath],
		rehypePlugins: [rehypeKatex],
	});
	const { code } = await processor.render(
		'<span lang="ja">**太字**</span> と $x^2$ の後に *続き*',
	);

	assert.match(code, /<span lang="ja"><strong>太字<\/strong><\/span> と /);
	assert.match(code, /<span class="katex">/);
	assert.match(code, /<math\b[^>]*>.*<msup><mi>x<\/mi><mn>2<\/mn><\/msup>/s);
	assert.match(code, / の後に <em>続き<\/em>/);
});
