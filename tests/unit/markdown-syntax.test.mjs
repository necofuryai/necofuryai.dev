import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import {
	checkMarkdown,
	formatIssue,
	inspectMarkdown,
} from "../../scripts/check-markdown.mjs";

const card = '::github{repo="owner/project"}';
const diagram = '::diagram{id="pipeline-timeline"}';
const draft = "---\ndraft: true\n---\n\n";

test("GitHub cards are standalone leaves with one owner and repository", async () => {
	for (const repo of ["user/project", "my-org/My_Project.js", "org/.github"]) {
		const result = await inspectMarkdown(`::github{repo="${repo}"}`);
		assert.deepEqual(result.issues, []);
		assert.deepEqual(result.components, [
			{ key: `github:${repo.toLowerCase()}`, line: 1 },
		]);
	}
	for (const source of [
		`:${card}\n\n## Hidden text`,
		`:${card}\n:::`,
		':github{repo="owner/name"}',
		'::github[label]{repo="owner/name"}',
		'::github[]{repo="owner/name"}',
		'::github{repo="owner/one" repo="owner/two"}',
		'::github{repo="owner/name" title="Other"}',
		`本文 ${card}`,
		"::github",
		'::github {repo="owner/name"}',
		'::github{repo="owner/name"',
		...[
			"/name",
			"owner/",
			"owner",
			"owner/..",
			"owner/a/b",
			"owner/a b",
			"https://github.com/a/b",
			"owner/repo?query",
		].map((repo) => `::github{repo="${repo}"}`),
	]) {
		const { issues, components } = await inspectMarkdown(source);
		assert.equal(issues[0]?.severity, "error", source);
		assert.equal(issues[0]?.line, 1, source);
		assert.deepEqual(components, [], source);
	}
});

test("diagrams require a standalone, unlabeled leaf with a registered ID", async () => {
	for (const source of [
		diagram,
		"::diagram{id='pipeline-timeline'}",
		"::diagram{id=pipeline-timeline}",
		`> ${diagram}`,
	]) {
		const valid = await inspectMarkdown(`Intro\n\n${source}  \n\nText`);
		assert.deepEqual(valid.issues, [], source);
		assert.deepEqual(valid.components, [
			{ key: "diagram:pipeline-timeline", line: 3 },
		]);
	}
	for (const source of [
		diagram.slice(1),
		`:${diagram}\nBody\n:::`,
		`Text ${diagram}`,
		`${diagram} text`,
		"::diagram",
		"Text ::diagram",
		"::diagram{#pipeline-timeline}",
		'::diagram[id]{id="pipeline-timeline"}',
		'::diagram[]{id="pipeline-timeline"}',
		'::diagram{id="pipeline-timeline" title="Title"}',
		'::diagram{id="bad" id="pipeline-timeline"}',
		'::diagram {id="pipeline-timeline"}',
		'::diagram{id="pipeline-timeline"',
		'::diagram{id="unknown"}',
	]) {
		const { issues, components } = await inspectMarkdown(`Intro\n\n${source}`);
		assert.equal(issues[0]?.severity, "error", source);
		assert.equal(issues[0]?.line, 3, source);
		assert.match(issues[0].message, /diagram/, source);
		assert.deepEqual(components, [], source);
	}
});

test("Mermaid validation reports the opening fence, including frontmatter and draft offsets", async () => {
	const invalid = "~~~mermaid\nflowchart LR\n A[Unfinished\n~~~";
	assert.equal(await inspectMarkdown(draft + invalid), null);
	for (const body of [
		invalid,
		"~~~mermaid\n~~~",
		'~~~mermaid\ngraph TD\n A --> B\n click A "https://example.org"\n~~~',
	]) {
		const { issues } = await inspectMarkdown(
			`${draft}Intro\n\n${body}`.replaceAll("\n", "\r\n"),
			{
				includeDrafts: true,
			},
		);
		assert.equal(issues.length, 1);
		assert.equal(issues[0].line, 7);
		assert.equal(issues[0].severity, "error");
		assert.match(issues[0].message, /Mermaid/);
	}
	const { issues } = await inspectMarkdown("~~~mermaid\ngraph TD\nA[");
	assert.equal(issues.length, 1);
	assert.match(issues[0].message, /閉じ忘れ/);
});

test("translations match Mermaid diagram counts without constraining labels or code examples", async (t) => {
	const ja = "```mermaid\ngraph TD\n A[原稿] --> B[公開]\n```";
	const en = "~~~mermaid\ngraph TD\n A[Draft] --> B[Publish]\n~~~";
	const directory = fixture(t, {
		"posts/ok.md": ja,
		"posts/en/ok.md": en,
		"posts/missing.md": `${ja}\n\n${ja}`,
		"posts/en/missing.md": `${en}\n\n~~~~md\n${en}\n~~~~`,
		"posts/example.md":
			":::code-group\n~~~mermaid [Source]\nUnfinished\n~~~\n\n~~~txt [Output]\nUnknown\n~~~\n:::",
	});
	const { issues } = await checkMarkdown({ directory });
	assert.equal(issues.length, 1);
	assert.equal(issues[0].line, 6);
	assert.match(issues[0].message, /missing\.md.*mermaid/);
});

const codeGroup = [
	":::code-group",
	"```sh [npm]",
	"npm install",
	"```",
	'~~~sh [pnpm] title="Linux"',
	"pnpm install",
	"~~~",
	":::",
].join("\n");

test("code groups require a closed container and distinct labels on at least two examples", async () => {
	const valid = await inspectMarkdown(codeGroup.replaceAll("\n", "\r\n"));
	assert.deepEqual(valid.issues, []);
	assert.deepEqual(valid.components, [{ key: "code-group:2", line: 1 }]);
	for (const source of [
		"::code-group",
		codeGroup.replace(":::code-group", "::: code-group"),
		codeGroup.replace(":::code-group", ":::code-group{}"),
		codeGroup.replace(":::code-group", ":::code-group[Extra]"),
		codeGroup.replace("[npm]", "[ ]"),
		codeGroup.replace("[npm]", "[ pnpm ]"),
		codeGroup.replace("[npm]", "[AWS  CLI]").replace("[pnpm]", "[AWS CLI]"),
		codeGroup.replace("[pnpm]", ""),
		codeGroup.replace("npm install", ""),
		codeGroup.replace("~~~sh", "Text\n\n~~~sh"),
		codeGroup.replace(/~~~sh.*~~~/s, ""),
		codeGroup.slice(0, -3),
	]) {
		const { issues, components } = await inspectMarkdown(source);
		assert.equal(issues[0]?.severity, "error", source);
		assert.match(issues[0].message, /code-group/, source);
		assert.deepEqual(components, [], source);
	}
});

test("translations can change tab labels but must keep the number of examples", async (t) => {
	const directory = fixture(t, {
		"posts/paired.md": codeGroup,
		"posts/en/paired.md": codeGroup.replace("[npm]", "[npm on Linux]"),
		"posts/other.md": codeGroup,
		"posts/en/other.md": codeGroup.replace(
			"\n:::",
			"\n~~~sh [yarn]\nyarn\n~~~\n:::",
		),
	});
	const { issues } = await checkMarkdown({ directory });
	assert.equal(issues.length, 2);
	assert.ok(
		issues.every(
			({ file, message }) =>
				file.endsWith("other.md") && /code-group:[23]/.test(message),
		),
	);
});

const figure =
	":::figure[図1　ビルド結果]\n\n![テストに合格](./test.png)\n\n:::";

test("figures require a caption, a single image and their own closing fence", async () => {
	const valid = await inspectMarkdown(figure.replaceAll("\n", "\r\n"));
	assert.deepEqual(valid.issues, []);
	assert.deepEqual(valid.components, [{ key: "figure", line: 1 }]);
	for (const invalid of [
		"::figure[Title]",
		"::: figure[Title]",
		":::figure[unclosed",
		":::figure\n![x](./x.png)\n:::",
		":::figure[   ]\n![x](./x.png)\n:::",
		":::figure[Text]{}\n![x](./x.png)\n:::",
		":::figure[Title]\n:::",
		":::figure[Title]\nText\n:::",
		":::figure[Title]\n![x](./x.png) and more\n:::",
		":::figure[Title]\n![x](< >)\n:::",
		":::figure[Title]\n![x][pic]\n:::\n\n[pic]: <>\n[pic]: ./image.png",
		":::figure[Title]\n![x](./x.png)\n![y](./y.jpg)\n:::",
		":::figure[Title]\n![x](./x.png)\n\n![y](./y.jpg)\n:::",
		figure.slice(0, -3),
	]) {
		const { issues, components } = await inspectMarkdown(`Intro\n\n${invalid}`);
		assert.equal(issues[0]?.severity, "error", invalid);
		assert.equal(issues[0]?.line, 3, invalid);
		assert.match(issues[0].message, /figure/, invalid);
		assert.deepEqual(components, [], invalid);
	}
});

test("captions, alt text and paths may be translated but figures cannot disappear", async (t) => {
	const directory = fixture(t, {
		"posts/paired.md": figure,
		"posts/en/paired.md": ":::figure[Results]\n![Passed](../test.png)\n:::",
		"posts/missing.md": figure,
		"posts/en/missing.md": "![Passed](../test.png)",
	});
	const { issues } = await checkMarkdown({ directory });
	assert.equal(issues.length, 1);
	assert.match(issues[0].message, /figure/);
});

test("image grids validate nested fences and count images across paragraphs", async () => {
	const literal = await inspectMarkdown(
		figure.replace("図1　ビルド結果", "pnpm check:warning の結果"),
	);
	assert.deepEqual(literal.issues, []);
	assert.deepEqual(literal.components, [{ key: "figure", line: 1 }]);
	const source = `::::image-grid\n![A](a.png)  \n![B](b.png)\n\n${figure}\n::::`;
	const valid = await inspectMarkdown(source.replaceAll("\n", "\r\n"));
	assert.deepEqual(valid.issues, []);
	assert.deepEqual(valid.components, [
		{ key: "image-grid:3", line: 1 },
		{ key: "figure", line: 5 },
	]);
	const missing = await inspectMarkdown(source.slice(0, -5));
	assert.match(missing.issues[0].message, /::::image-grid の閉じ忘れ/);
	for (const invalid of [
		":::image-grid\n:::",
		"::image-grid",
		"::: image-grid",
		":::image-grid{#extra}\n![A](a.png)\n:::",
		":::image-grid\n![A](a.png) text\n:::",
		":::image-grid\n![A][pic]\n:::\n\n[pic]: <>",
		":::image-grid\n- ![A](a.png)\n:::",
		':::image-grid\n::github{repo="owner/name"}\n:::',
	]) {
		const { issues } = await inspectMarkdown(invalid);
		assert.equal(issues[0]?.line, 1, invalid);
		assert.match(issues[0].message, /image-grid/, invalid);
	}
});

test("translated image grids keep the image count while allowing localized paths", async (t) => {
	const pair = ":::image-grid\n![A](a.png)\n![B](b.png)\n:::";
	const directory = fixture(t, {
		"posts/ok.md": pair,
		"posts/en/ok.md": pair.replaceAll(".png", "-en.png"),
		"posts/mismatch.md": pair,
		"posts/en/mismatch.md": pair.replace("![B](b.png)", ""),
	});
	const { issues } = await checkMarkdown({ directory });
	assert.equal(issues.length, 2);
	assert.ok(
		issues.every(
			({ file, message }) =>
				file.endsWith("mismatch.md") && /image-grid:[12]/.test(message),
		),
	);
});

test("steps count only direct items and require one complete ordered list", async () => {
	const source =
		"::::steps\n1. Build\n   - Nested\n2. Verify\n\n   :::tip\n   Check logs\n   :::\n::::";
	for (const newline of ["\n", "\r\n"]) {
		const valid = await inspectMarkdown(source.replaceAll("\n", newline));
		assert.deepEqual(valid.issues, []);
		assert.deepEqual(valid.components, [
			{ key: "steps:2", line: 1 },
			{ key: "tip", line: 6 },
		]);
	}
	const missing = await inspectMarkdown(source.slice(0, -5));
	assert.match(missing.issues[0].message, /::::steps の閉じ忘れ/);
	for (const bad of [
		"::steps",
		"::: steps",
		":::steps extra",
		":::steps\n:::",
		":::steps[]\n1. A\n:::",
		":::steps{}\n1. A\n:::",
		":::steps\n- A\n:::",
		":::steps\n1. A\n2.\n:::",
		":::steps\n1. <!-- TODO -->\n2. B\n:::",
		":::steps\n1. A\n\nText\n:::",
		":::steps\n1. A\n\n- B\n:::",
	]) {
		const { issues, components } = await inspectMarkdown(`Intro\n\n${bad}`);
		assert.equal(issues[0]?.severity, "error", bad);
		assert.equal(issues[0]?.line, 3, bad);
		assert.match(issues[0].message, /steps/, bad);
		assert.deepEqual(components, [], bad);
	}
});

test("translated steps can change wording but must preserve the item count", async (t) => {
	const directory = fixture(t, {
		"posts/paired.md": ":::steps\n1. 手順\n:::",
		"posts/en/paired.md": ":::steps\n1. Step\n:::",
		"posts/other.md": ":::steps\n1. ビルド\n2. 動作確認\n:::",
		"posts/en/other.md": ":::steps\n1. Build\n:::",
	});
	const { issues } = await checkMarkdown({ directory });
	assert.equal(issues.length, 2);
	assert.ok(
		issues.every(
			({ file, message }) =>
				file.endsWith("other.md") && /steps:[12]/.test(message),
		),
	);
});

test("timelines allow free-form labels and only accept a single unordered list", async () => {
	const valid = await inspectMarkdown(
		":::timeline\r\n- **10:00** Start\r\n- Later\r\n:::",
	);
	assert.deepEqual(valid.components, [{ key: "timeline:2", line: 1 }]);
	assert.deepEqual(valid.issues, []);
	for (const bad of [
		"::timeline",
		"::: timeline",
		":::timeline extra",
		":::timeline\n:::",
		":::timeline[Title]\n- A\n:::",
		":::timeline{#custom}\n- A\n:::",
		":::timeline\n1. A\n:::",
		":::timeline\n- A\n-\n:::",
		":::timeline\n- <!-- TODO -->\n:::",
		":::timeline\n- A\n\nText\n:::",
		":::timeline\n- A",
	]) {
		const { issues, components } = await inspectMarkdown(bad);
		assert.equal(issues[0]?.severity, "error", bad);
		assert.match(issues[0].message, /timeline/, bad);
		assert.deepEqual(components, [], bad);
	}
});

test("translation checks distinguish timelines from steps and compare event counts", async (t) => {
	const directory = fixture(t, {
		"posts/paired.md": ":::timeline\n- **10:00** 開始\n:::",
		"posts/en/paired.md": ":::timeline\n- **10 am** Start\n:::",
		"posts/count.md": ":::timeline\n- 開始\n- 完了\n:::",
		"posts/en/count.md": ":::timeline\n- Start\n:::",
		"posts/type.md": ":::timeline\n- 完了\n:::",
		"posts/en/type.md": ":::steps\n1. Done\n:::",
	});
	const { issues } = await checkMarkdown({ directory });
	assert.deepEqual(
		issues
			.map(({ message }) => message.match(/(steps|timeline):\d+/)?.[0])
			.sort(),
		["steps:1", "timeline:1", "timeline:1", "timeline:2"],
	);
});

test("admonitions accept labels and the five equivalent GitHub alert types", async () => {
	for (const name of ["note", "tip", "important", "warning", "caution"]) {
		for (const source of [
			`:::${name}[タイトル]\n本文\n:::`,
			`> [!${name.toUpperCase()}]\n> **Text**`,
		]) {
			const { issues, components } = await inspectMarkdown(source);
			assert.deepEqual(issues, [], source);
			assert.deepEqual(components, [{ key: name, line: 1 }]);
		}
	}
	for (const source of [
		":::warn\ntext\n:::",
		"::githb{repo=org/name}",
		":note[inline]",
		"::warning",
		":::note\n:::",
		":::tip[title only]\n:::",
		":::tip\n[ref]: https://example.com\n:::",
		"> [!WARN]\n> Text",
		"> [!NOTE] Text",
		"> [!NOTE]",
		":::",
	]) {
		assert.equal(
			(await inspectMarkdown(source)).issues[0]?.severity,
			"error",
			source,
		);
	}
});

test("the closing fence belongs to the current container or code block", async () => {
	for (const source of [
		"::::note\n:::tip\ntext\n:::\n::::",
		"- :::important\n  Content\n  :::",
		"> :::warning\n> Content\n> ::::  \n> more",
		"~~~md\n:::github\n~~~",
		"> ```js\n> :::tip\n> ```",
		":::tip\r\ntext\r\n:::",
		"> $$\n> x\n> $$",
	]) {
		assert.deepEqual((await inspectMarkdown(source)).issues, [], source);
	}
	for (const source of [
		":::note\nbody",
		"::::note\n:::tip\ntext\n:::",
		"::::note\ntext\n:::",
		":::tip\n\n    :::",
		"~~~js\ntext",
		"````md\n```",
		"~~~md\n    ~~~",
		"```txt\n> ```",
		"$$\nx\n:::github",
	]) {
		const { issues } = await inspectMarkdown(source);
		assert.match(issues[0]?.message ?? "", /閉じ忘れ/, source);
		assert.equal(issues[0].line, 1);
	}
});

test("examples, math, URLs, escaped punctuation and ordinary prose stay literal", async () => {
	for (const source of [
		`\`${diagram}\` and $${diagram}$`,
		`~~~md\n${diagram}\n~~~`,
		`$$\n${diagram}\n$$`,
		'\\:\\:diagram{id="pipeline-timeline"}',
		"utils::diagram",
		"`:::github` and `**注記：**手順`",
		"~~~md\n:::github\n**注記：**手順\n~~~",
		"Example:\n\n    ::github\n    **注記：**手順",
		"$$\n:::github\n**注記：**手順\n$$",
		"$**注記：**手順$",
		"\\:\\:\\:github and \\*\\*注記：\\*\\*手順",
		"&#42;&#42;注記：&#42;&#42;手順",
		"**注記**：手順。**注意。**",
		"12:34:56 localhost:4321 std::vector src/**/*.ts 2 ** 3",
		"> Quoted text\n> [!not-an-alert]",
	]) {
		const { issues, components } = await inspectMarkdown(source);
		assert.deepEqual(issues, [], source);
		assert.deepEqual(components, [], source);
	}
});

test("malformed blocks and emphasis report file lines with either line ending", async () => {
	for (const newline of ["\n", "\r\n"]) {
		const source = [
			"---",
			"title: Example",
			"---",
			"",
			":::note oops",
			"text",
			":::",
			"**注意：**本文",
		].join(newline);
		const { issues } = await inspectMarkdown(source);
		assert.deepEqual(
			issues.map(({ line, severity }) => [line, severity]),
			[
				[5, "error"],
				[7, "error"],
				[8, "warning"],
			],
		);
	}
});

test("failed emphasis warns once per source line, even across inline nodes", async () => {
	const source =
		"---\ntitle: Example\n---\n\n本文\n**注記：**手順\n\n**`設定`**を確認\n\n::github";
	const { issues } = await inspectMarkdown(source);
	assert.deepEqual(
		issues.map(({ line, severity }) => [line, severity]),
		[
			[6, "warning"],
			[8, "warning"],
			[10, "error"],
		],
	);
});

function fixture(t, files) {
	const directory = mkdtempSync(join(tmpdir(), "markdown-check-"));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	for (const [file, source] of Object.entries({
		"spec/about.md": "About",
		...files,
	})) {
		const path = join(directory, "src/content", file);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, source);
	}
	return directory;
}

test("the Markdown check validates series fields and counts only original installments", async (t) => {
	const installment = (order, draft = false) =>
		`---\nseries: { id: go-http, order: ${order} }\ndraft: ${draft}\n---\n\nText`;
	const directory = fixture(t, {
		"posts/first.md": installment(1),
		"posts/en/first.md": installment(1),
		"posts/next.md": installment(1, true),
		"posts/invalid.md": installment(0, true),
	});
	assert.deepEqual((await checkMarkdown({ directory })).issues, []);
	const { issues } = await checkMarkdown({ directory, includeDrafts: true });
	assert.equal(issues.length, 2);
	assert.ok(
		issues.some(
			(issue) =>
				issue.file.endsWith("invalid.md") && /series/.test(issue.message),
		),
	);
	assert.ok(issues.some((issue) => /go-http.*第1回.*重複/.test(issue.message)));
});

test("an empty blog still checks the standalone pages", async (t) => {
	const directory = fixture(t, { "spec/privacy.md": "::github" });
	const { checked, issues } = await checkMarkdown({ directory });
	assert.equal(checked, 2);
	assert.equal(issues.length, 1);
	assert.match(issues[0].file, /privacy\.md$/);
});

test("Bits report empty parts at the source lines and ignore literal markers", async () => {
	const marker = "<!-- thread -->";
	for (const [body, line] of [
		["", 1],
		[`${marker}\nNext`, 1],
		[`First\n${marker}`, 2],
		[`First\n${marker}\n${marker}\nNext`, 3],
		[`First\n${marker}\n[ref]: /only-definition`, 2],
	]) {
		const { issues } = await inspectMarkdown(body, { isBit: true });
		assert.equal(issues.length, 1, body);
		assert.equal(issues[0].line, line);
		assert.match(issues[0].message, /本文がありません/);
	}
	const literal = await inspectMarkdown(`~~~md\n${marker}\n~~~`, {
		isBit: true,
	});
	assert.deepEqual(literal.issues, []);
});

test("Bits and posts have separate IDs and translation checks", async (t) => {
	const source =
		"---\nbitId: f86f42ba-3c4f-4e21-ad8a-ff66f5d12e66\ntitle: Bit\npublished: 2026-12-23T10:00:00+09:00\n---\n\n";
	const directory = fixture(t, {
		"posts/test.md": card,
		"bits/test.md": `${source}First\n\n<!-- thread -->\n\n${diagram}`,
		"bits/en/test.md": `${source}A translation`,
		"bits/invalid.md": `${source}Text\n<!-- thread -->`
			.replace("f86f", "a86f")
			.replaceAll("\n", "\r\n"),
		"bits/draft.md": `${draft}<!-- thread -->`,
	});
	const { checked, issues } = await checkMarkdown({ directory });
	assert.equal(checked, 5);
	assert.equal(issues.length, 2);
	const output = issues.map(formatIssue).join("\n").replaceAll("\\", "/");
	assert.match(
		output,
		/bits\/test.md:11: error: .*bits\/en\/test.md.*diagram:/,
	);
	assert.match(output, /bits\/invalid.md:8: error: .*本文がありません/);
});

test("only published pairs must match, regardless of order, labels or card casing", async (t) => {
	const directory = fixture(t, {
		"posts/guide/index.md": `${card}\n\n:::note[補足]\n本文\n:::`,
		"posts/en/guide/index.md":
			'> [!NOTE]\n> Text\n\n::github{repo="Owner/Project"}',
		"posts/untranslated.md": card,
		"posts/pending.md": card,
		"posts/en/pending.md": `${draft}::github`,
		"posts/hidden.md": `${draft}:::tip`,
		"posts/en/hidden.md": "::github",
		"posts/en/orphan.md": card,
	});
	assert.deepEqual(await checkMarkdown({ directory }), {
		checked: 5,
		issues: [],
	});
	const all = await checkMarkdown({ directory, includeDrafts: true });
	assert.equal(all.checked, 9);
	assert.deepEqual(all.issues.map((issue) => issue.line).sort(), [1, 5, 5]);
});

test("published translations must contain each diagram the same number of times", async (t) => {
	const directory = fixture(t, {
		"posts/guide.md": `${diagram}\n\n${diagram}`,
		"posts/en/guide.md": diagram,
		"posts/pending.md": diagram,
		"posts/en/pending.md": `${draft}Draft`,
	});
	const { issues } = await checkMarkdown({ directory });
	assert.equal(issues.length, 1);
	assert.equal(issues[0].line, 3);
	assert.equal(issues[0].severity, "error");
	assert.match(issues[0].message, /diagram:pipeline-timeline/);
});

test("translation checks catch missing, extra and changed components with source lines", async (t) => {
	const directory = fixture(t, {
		"posts/post.md": `${card}\n\n${card}\n\n:::tip\n本文\n:::`,
		"posts/en/post.md": `${card}\n\n::github{repo="owner/other"}\n\n> [!NOTE]\n> Text`,
		"spec/en/about.md": `${draft}:::github`,
	});
	const { issues } = await checkMarkdown({ directory });
	assert.equal(issues.length, 5);
	const output = issues.map(formatIssue).join("\n").replaceAll("\\", "/");
	assert.match(
		output,
		/posts\/post.md:3: error: .*en\/post.md.*github:owner\/project/,
	);
	assert.match(output, /posts\/en\/post.md:3: error: .*github:owner\/other/);
	assert.match(output, /posts\/post.md:5: error: .*tip/);
	assert.match(output, /posts\/en\/post.md:5: error: .*note/);
	assert.match(output, /spec\/en\/about.md:5: error: .*::github/);
});

test("duplicate IDs and frontmatter errors identify the affected files", async (t) => {
	const directory = fixture(t, {
		"posts/guide.md": card,
		"posts/guide/index.md": card,
		"posts/invalid.md": "---\ntitle: one\ntitle: two\n---\n",
	});
	const { issues } = await checkMarkdown({ directory });
	assert.equal(issues.length, 2);
	const output = issues.map(formatIssue).join("\n").replaceAll("\\", "/");
	assert.match(output, /posts\/guide\/index.md:1: error: .*posts\/guide.md/);
	assert.match(output, /posts\/invalid.md:3: error:/);
});

test("published Markdown has valid syntax and matching translated components", async () => {
	const { issues } = await checkMarkdown();
	for (const issue of issues) {
		if (issue.severity === "warning") console.warn(formatIssue(issue));
	}
	const errors = issues.filter((issue) => issue.severity === "error");
	assert.equal(errors.length, 0, errors.map(formatIssue).join("\n"));
});
