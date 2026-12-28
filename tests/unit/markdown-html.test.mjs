import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import rehypeComponents from "rehype-components";
import rehypeKatex from "rehype-katex";
import remarkDirective from "remark-directive";
import remarkMath from "remark-math";
import { AdmonitionComponent } from "../../src/plugins/rehype-component-admonition.mjs";
import { parseDirectiveNode } from "../../src/plugins/remark-directive-rehype.js";

test("admonitions separate optional labels from the body without dropping paragraphs", async () => {
	const note = (props, children) =>
		AdmonitionComponent(props, children, "note");
	const processor = await createMarkdownProcessor({
		syntaxHighlight: false,
		remarkPlugins: [remarkDirective, parseDirectiveNode],
		rehypePlugins: [[rehypeComponents, { components: { note } }]],
	});
	const { code } = await processor.render(
		":::note[補足]\n最初\n\n最後\n:::\n\n:::note\n本文\n:::",
	);
	assert.match(code, /<div>補足<\/div><\/span><p>最初<\/p><p>最後<\/p>/);
	assert.match(code, /<span class="bdm-title">NOTE<\/span><p>本文<\/p>/);
});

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
