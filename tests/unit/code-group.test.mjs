import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import remarkDirective from "remark-directive";
import remarkSectionize from "remark-sectionize";
import { visit } from "unist-util-visit";
import { parseDirectiveNode } from "../../src/plugins/remark-directive-rehype.js";

// Capture what Expressive Code will receive, before highlighting.
const processor = await createMarkdownProcessor({
	syntaxHighlight: false,
	remarkPlugins: [remarkDirective, remarkSectionize, parseDirectiveNode],
	rehypePlugins: [
		() => (tree, file) => {
			const meta = [];
			visit(tree, { type: "element", tagName: "code" }, (node) => {
				meta.push(node.data?.meta);
			});
			file.data.astro.frontmatter.codeMeta = meta;
		},
	],
});

const group = [
	":::code-group",
	'~~~js [JavaScript] title="main.js" {1} collapse={2-3}',
	"const x = 1;",
	"const y = 2;",
	"console.log(x + y);",
	"~~~",
	"",
	"```sh [CLI & <script>]",
	"echo 3",
	"```",
	":::",
].join("\n");

test("a group renders every label and code block and preserves other fence options", async () => {
	const { code, metadata } = await processor.render(
		`## Example\n\n${group}\n\n${group}\n\n~~~sh [literal]\nplain\n~~~`,
	);
	assert.equal(code.match(/<code-tabs>/g)?.length, 2);
	assert.match(
		code,
		/<strong>JavaScript<\/strong>\s*<pre><code class="language-js">const x/,
	);
	assert.match(
		code,
		/<strong>CLI (?:&#x26;|&amp;) (?:&#x3C;|&lt;)script.*?<\/strong>\s*<pre><code class="language-sh">echo 3/,
	);
	assert.doesNotMatch(code, /<script>|\bhidden\b|<button|role="tab/);
	const meta = ['title="main.js" {1} collapse={2-3}', undefined];
	assert.deepEqual(metadata.frontmatter.codeMeta, [
		...meta,
		...meta,
		"[literal]",
	]);
});

test("invalid groups keep their content and literal examples stay ordinary code", async () => {
	for (const source of [
		group.replace("[JavaScript]", "[]"),
		group.replace("[JavaScript]", "[CLI & <script>]"),
		group.replace(":::code-group", ":::code-group{#custom}"),
		group.replace(":::code-group", ":::code-group\n\nExplanation"),
		`~~~~markdown\n${group}\n~~~~`,
	]) {
		const { code } = await processor.render(source);
		assert.doesNotMatch(code, /<code-tabs/);
		assert.match(code, /echo 3/);
		assert.match(code, /const x/);
	}
});
