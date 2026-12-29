import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import rehypeComponents from "rehype-components";
import rehypeKatex from "rehype-katex";
import remarkDirective from "remark-directive";
import remarkMath from "remark-math";
import { AdmonitionComponent } from "../../src/plugins/rehype-component-admonition.mjs";
import { rehypeKatexStyles } from "../../src/plugins/rehype-katex-styles.mjs";
import { remarkBitThread } from "../../src/plugins/remark-bit-thread.js";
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

const mathProcessor = await createMarkdownProcessor({
	syntaxHighlight: false,
	remarkPlugins: [remarkMath, remarkBitThread],
	rehypePlugins: [rehypeKatex, rehypeKatexStyles],
});

test("inline HTML and KaTeX preserve the surrounding Markdown", async () => {
	const { code, metadata } = await mathProcessor.render(
		'<span lang="ja">**太字**</span> と $x^2$ の後に *続き*',
	);

	assert.match(code, /<span lang="ja"><strong>太字<\/strong><\/span> と /);
	assert.match(code, /<span class="katex">/);
	assert.match(code, /<math\b[^>]*>.*<msup><mi>x<\/mi><mn>2<\/mn><\/msup>/s);
	assert.match(code, / の後に <em>続き<\/em>/);
	assert.equal(metadata.frontmatter.hasKatex, true);
	assert.doesNotMatch(code, /katex-viewport/);
});

test("only rendered formulas request KaTeX styles, independently for each entry", async () => {
	for (const [input, expected] of [
		["| Value |\n| --- |\n| $x^2$ |", true],
		["~~~md\n$$\nx^2\n$$\n~~~", false],
		["$y$", true],
		["Cost: \\$5 and `$x$`", false],
		["Plain text", false],
	]) {
		const { metadata } = await mathProcessor.render(input);
		assert.equal(metadata.frontmatter.hasKatex, expected, input);
	}
});

test("display math in a later Bit part has a native keyboard scroller before hydration", async () => {
	for (const [dir, label] of [
		["", "数式"],
		["en/", "Equation"],
	]) {
		const { code, metadata } = await mathProcessor.render(
			"First\n\n<!-- thread -->\n\n$$\nx^2\n$$",
			{
				fileURL: new URL(`file:///src/content/bits/${dir}test.md`),
			},
		);
		assert.equal(metadata.frontmatter.hasKatex, true);
		assert.equal(code.match(/class="katex-display-container"/g)?.length, 1);
		assert.match(
			code,
			/data-bit-part="2".*class="katex-viewport".*tabindex="0".*class="katex-display"/s,
		);
		assert.ok(code.includes(`aria-label="${label}"`));
	}
});
