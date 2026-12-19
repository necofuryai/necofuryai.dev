import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import remarkDirective from "remark-directive";
import remarkMath from "remark-math";
import remarkSectionize from "remark-sectionize";
import { parseDirectiveNode } from "../../src/plugins/remark-directive-rehype.js";
import {
	getDiagram,
	parseDiagramDirective,
} from "../../src/utils/diagrams/registry.ts";

const processor = await createMarkdownProcessor({
	syntaxHighlight: false,
	remarkPlugins: [
		remarkMath,
		remarkDirective,
		remarkSectionize,
		parseDirectiveNode,
	],
});
const diagram = '::diagram{id="pipeline-timeline"}';

test("Markdown emits independent, localized diagram hosts in the article flow", async () => {
	for (const lang of ["ja", "en"]) {
		const { code } = await processor.render(
			`## Demo\n\nFirst\n\n${diagram}\n\nNext\n\n${diagram}\n\nLast`,
			{ frontmatter: { lang } },
		);
		const { title, summary } = getDiagram("pipeline-timeline", lang);
		const host = `<article-diagram class="not-prose" data-diagram="pipeline-timeline"><strong>${title}</strong><p>${summary}</p></article-diagram>`;
		assert.ok(
			code.includes(`<p>First</p>${host}<p>Next</p>${host}<p>Last</p>`),
		);
		assert.doesNotMatch(code, /id="pipeline-timeline"|::diagram/);
	}
});

test("only a registered leaf can activate a diagram, and code examples stay literal", async () => {
	for (const literal of [
		`\`${diagram}\``,
		`~~~markdown\n${diagram}\n~~~`,
		`$$\n${diagram}\n$$`,
		"::diagram{id=unknown}",
		"::diagram{id=constructor}",
		"::diagram{id=pipeline-timeline extra=x}",
		`:${diagram}\n\nOther text\n:::`,
	]) {
		const { code } = await processor.render(literal);
		assert.doesNotMatch(code, /<article-diagram/);
		assert.match(code, /::diagram/);
	}
	assert.equal(parseDiagramDirective('::diagram{id="../../x"}'), undefined);
});
