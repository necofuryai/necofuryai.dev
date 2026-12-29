import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { GithubAlertType } from "remark-github-admonitions-to-directives";
import { SKIP, visit } from "unist-util-visit";
import { splitBitThread } from "../src/plugins/remark-bit-thread.js";
import { bitEntryId } from "../src/utils/bits/bit-slug.ts";
import { bitSchema, validateBitIds } from "../src/utils/bits/bit-source.ts";
import { renderMermaid } from "../src/utils/diagrams/mermaid.mjs";
import { parseDiagramDirective } from "../src/utils/diagrams/registry.ts";
import { parseCodeGroup } from "../src/utils/markdown/code-group.mjs";
import { parseGitHubDirective } from "../src/utils/markdown/github-card.ts";
import {
	hasClosingFence,
	listDirectives,
	parseListDirective,
} from "../src/utils/markdown/markdown-directives.mjs";
import {
	figureHint,
	gridHint,
	imageDirectiveParser,
} from "../src/utils/markdown/markdown-images.mjs";
import { groupSeries, seriesSchema } from "../src/utils/post-series.ts";
import { parseMarkdown, postId } from "./markdown-source.ts";

const admonitions = new Set(
	Object.values(GithubAlertType).map((name) => name.toLowerCase()),
);
const cardHint =
	'GitHub カードは ::github{repo="owner/repo"} の形式で単独の行に書いてください。';
const codeGroupHint =
	":::code-group と ::: の間にコードブロックを2つ以上置き、各言語名の後に [npm] のように異なるタブ名を書いてください。";
const diagramHint =
	'図は ::diagram{id="pipeline-timeline"} の形式で単独の行に書き、登録済みの ID を1つだけ指定してください。';
const root = fileURLToPath(new URL("../", import.meta.url));

function checkDirective(node, raw, error, record, parseImage) {
	const { name, type, children, attributes } = node;
	if (name === "figure" || name === "image-grid") {
		const parsed = parseImage(node, raw);
		if (parsed.error) error(parsed.error);
		else if (parsed.items) record(`${name}:${parsed.items.length}`);
		else record(name);
		return;
	}
	if (listDirectives.has(name)) {
		const parsed = parseListDirective(node, raw);
		if (parsed.list) record(`${name}:${parsed.list.children.length}`);
		else error(parsed.error);
		return;
	}
	if (name === "diagram") {
		// remark collapses duplicate attributes and drops empty labels.
		const id = type === "leafDirective" && parseDiagramDirective(raw);
		if (id) record(`diagram:${id}`);
		else error(diagramHint);
		return;
	}
	if (name === "github") {
		const repo = type === "leafDirective" && parseGitHubDirective(raw);
		if (repo) record(`github:${repo.toLowerCase()}`);
		else error(cardHint);
		return;
	}
	if (name === "code-group") {
		const fence = raw.match(/^:+/)[0];
		if (type === "containerDirective" && !hasClosingFence(node, raw, fence)) {
			error(
				`${fence}code-group の閉じ忘れです。末尾に ${fence} を追加してください。`,
			);
		} else if (parseCodeGroup(node, raw)) {
			record(`code-group:${children.length}`);
		} else {
			error(codeGroupHint);
		}
		return;
	}
	if (!admonitions.has(name)) {
		// remark-directive also parses colons in prose such as "localhost:4321".
		if (
			type !== "textDirective" ||
			children.length ||
			Object.keys(attributes).length
		) {
			error(`未登録のディレクティブ「${name}」です。`);
		}
		return;
	}
	if (type !== "containerDirective") {
		error(`注意書きは :::${name} で始め、本文の後に ::: で閉じてください。`);
		return;
	}
	const fence = raw.match(/^:+/)[0];
	if (!hasClosingFence(node, raw, fence)) {
		error(
			`${fence}${name} の閉じ忘れです。末尾に ${fence} を追加してください。`,
		);
	} else if (
		!children.some(
			(child) =>
				!child.data?.directiveLabel &&
				child.type !== "definition" &&
				child.type !== "footnoteDefinition",
		)
	) {
		error(`:::${name} に本文がありません。`);
	} else {
		record(name);
	}
}

// Read the declaration before the site's GitHub alert plugin replaces the
// blockquote with a container that has no source fence or position.
function checkAlert(node, error, record) {
	const first = node.children[0];
	if (first?.type !== "paragraph" || first.children[0]?.type !== "text") return;
	const text = first.children[0].value;
	const declaration = text.split("\n", 1)[0].trim();
	const name = declaration.match(/^\[!(\w+)\](?:\s|$)/)?.[1];
	if (!name) return;
	if (!Object.hasOwn(GithubAlertType, name)) {
		error(`GitHub アラート [!${name}] は未対応です。`);
	} else if (declaration !== `[!${name}]`) {
		error(`[!${name}] は引用の先頭に置き、本文は次の行から書いてください。`);
	} else if (
		node.children.length === 1 &&
		first.children.length === 1 &&
		!text.trim().includes("\n")
	) {
		error(`[!${name}] に本文がありません。`);
	} else {
		record(name.toLowerCase());
	}
}

function malformedDirective(text) {
	if (/::[ \t]*github[ \t]*(?:\{|\[)/i.test(text)) return cardHint;
	if (
		/::[ \t]*diagram[ \t]*(?:\{|\[)/i.test(text) ||
		/(?:^|\s)::diagram\b/i.test(text)
	)
		return diagramHint;
	const match = text.match(/^[ \t>]*(:{2,})[ \t]*([\w-]*)[ \t]*(.*)$/);
	if (!match) return;
	const [, fence, name, rest] = match;
	if (name === "figure") return figureHint;
	if (name === "image-grid") return gridHint;
	if (listDirectives.has(name)) return listDirectives.get(name).hint;
	if (name === "github") return cardHint;
	if (name === "code-group") return codeGroupHint;
	if (name === "diagram") return diagramHint;
	if (
		admonitions.has(name) ||
		rest.startsWith("{") ||
		rest.startsWith("[") ||
		(fence.length >= 3 && !rest.trim())
	) {
		return "ディレクティブとして解釈されません。コロンの数と属性の書き方を確認してください。";
	}
}

// The parser leaves malformed directives and failed emphasis in text nodes.
// Use the source spelling so escaped punctuation and entities stay literal.
function checkText(raw, firstLine, start, body, issues, warned) {
	let line = firstLine;
	let offset = start;
	for (const part of raw.split("\n")) {
		// Drop a possible CR for the line match, but keep the original offsets.
		const message = malformedDirective(part.trimEnd());
		if (message) issues.push({ line, severity: "error", message });
		for (const match of part.matchAll(/(?<![\\*])\*\*(?!\*)/g)) {
			const index = offset + match.index;
			const before = body[index - 1] ?? "";
			const after = body[index + 2] ?? "";
			if (before === "/" || after === "/") continue;
			if (/[\p{L}\p{N}]/u.test(before) === /[\p{L}\p{N}]/u.test(after))
				continue;
			if (!warned.has(line)) {
				warned.add(line);
				issues.push({
					line,
					severity: "warning",
					message:
						"太字の ** が本文に残っています。句読点や括弧の位置を確認してください。",
				});
			}
			break;
		}
		offset += part.length + 1;
		line++;
	}
}

export async function inspectMarkdown(
	source,
	{ isPost = true, isBit = false, includeDrafts = false } = {},
) {
	const parsed = await parseMarkdown(source, { isPost, includeDrafts });
	if (!parsed) return null;
	const { body, tree, frontmatter, trimmedLines } = parsed;
	const issues = [];
	const components = [];
	const diagrams = [];
	const warned = new Set();
	if (isBit) {
		const { issue } = splitBitThread(tree);
		if (issue && (body || frontmatter.draft !== true)) {
			issues.push({
				line: issue.line + trimmedLines,
				severity: "error",
				message: issue.message,
			});
		}
	}
	const parseImage = imageDirectiveParser(tree);
	visit(tree, (node, _index, parent) => {
		// The figure label is plain text. A colon in a command such as
		// "pnpm check:warning" must not be treated as another directive.
		if (parent?.name === "figure" && node.data?.directiveLabel) return SKIP;
		const { start, end } = node.position;
		const line = start.line + trimmedLines;
		const error = (message) =>
			issues.push({ line, severity: "error", message });
		const record = (key) => components.push({ line, key });
		const raw = body.slice(start.offset, end.offset);
		if (node.type.endsWith("Directive")) {
			checkDirective(node, raw, error, record, parseImage);
		} else if (node.type === "blockquote") {
			checkAlert(node, error, record);
		} else if (node.type === "code" || node.type === "math") {
			const fence = raw.match(/^(`{3,}|~{3,}|\${2,})/)?.[0];
			if (fence && !hasClosingFence(node, raw, fence)) {
				const kind = node.type === "code" ? "コード" : "数式";
				error(
					`${kind}ブロックの閉じ忘れです。末尾に ${fence} を追加してください。`,
				);
			} else if (
				node.type === "code" &&
				node.lang === "mermaid" &&
				parent?.name !== "code-group"
			) {
				diagrams.push({ line, source: node.value });
				record("mermaid");
			}
		} else if (
			node.type === "text" &&
			(raw.includes("::") || raw.includes("**"))
		) {
			checkText(raw, line, start.offset, body, issues, warned);
		}
	});
	// Validate both themes with the actual renderer, including its resource
	// and external-reference checks. Report the fence in the original file.
	for (const diagram of diagrams) {
		const { error } = await renderMermaid(diagram.source);
		if (error)
			issues.push({
				line: diagram.line,
				severity: "error",
				message: `Mermaid の図を描画できません。 ${error}`,
			});
	}
	return { frontmatter, components, issues };
}

// Ignore order and translated labels, but match every occurrence once.
function unmatchedComponents(source, other) {
	const remaining = other.components.map(({ key }) => key);
	const issues = [];
	for (const { key, line } of source.components) {
		const index = remaining.indexOf(key);
		if (index === -1) {
			issues.push({
				file: source.file,
				line,
				severity: "error",
				message: `${other.file} に対応する「${key}」がありません。`,
			});
		} else {
			remaining.splice(index, 1);
		}
	}
	return issues;
}

export async function checkMarkdown({
	directory = root,
	includeDrafts = false,
} = {}) {
	const issues = [];
	let checked = 0;
	for (const collection of ["posts", "bits", "spec"]) {
		const posts = new Map();
		const bits = [];
		const seriesPosts = [];
		const isPost = collection !== "spec";
		const isBit = collection === "bits";
		const dir = join("src", "content", collection);
		const paths = globSync(isBit ? "**/*.md" : "**/*.{md,mdx}", {
			cwd: join(directory, dir),
		}).sort();
		if (!isPost && !paths.length)
			throw new Error(`No Markdown files in ${dir}`);
		for (const path of paths) {
			const file = join(dir, path);
			const source = readFileSync(join(directory, file), "utf8");
			let result;
			try {
				result = await inspectMarkdown(source, {
					isPost,
					isBit,
					includeDrafts,
				});
			} catch (error) {
				if (error.name !== "YAMLParseError")
					throw new Error(`Cannot parse ${file}`, { cause: error });
				issues.push({
					file,
					line: error.linePos?.[0]?.line ?? 1,
					severity: "error",
					message: error.message.split("\n", 1)[0],
				});
				checked++;
				continue;
			}
			if (!result) continue;
			const { frontmatter, components } = result;
			let id;
			if (collection === "posts" && frontmatter.series !== undefined) {
				id = postId(path, frontmatter);
				const series = seriesSchema.safeParse(frontmatter.series);
				if (!series.success) {
					issues.push({
						file,
						line: 1,
						severity: "error",
						message: `series の指定を確認してください。 ${series.error.message}`,
					});
				} else if (!id.startsWith("en/")) {
					seriesPosts.push({ slug: id, data: { series: series.data } });
				}
			}
			if (isBit) {
				try {
					id = bitEntryId(path);
					bits.push({ id, data: bitSchema.parse(frontmatter) });
				} catch (error) {
					issues.push({
						file,
						line: 1,
						severity: "error",
						message: error.message,
					});
					checked++;
					continue;
				}
			}
			if (isPost && frontmatter.draft !== true) {
				id ??= postId(path, frontmatter);
				const previous = posts.get(id);
				if (previous) {
					issues.push({
						file,
						line: 1,
						severity: "error",
						message: `記事 ID「${id}」が ${previous.file} と重複しています。`,
					});
					checked++;
					continue;
				}
				posts.set(id, { file, components, issues: result.issues });
			} else {
				checked++;
				for (const issue of result.issues) issues.push({ file, ...issue });
			}
		}
		if (isBit || seriesPosts.length) {
			try {
				if (isBit) validateBitIds(bits);
				else groupSeries(seriesPosts);
			} catch (error) {
				issues.push({
					file: dir,
					line: 1,
					severity: "error",
					message: error.message,
				});
			}
		}
		checked += checkPairs(posts, issues, includeDrafts);
	}
	return { checked, issues };
}

function checkPairs(posts, issues, includeDrafts) {
	let checked = 0;
	for (const [id, post] of posts) {
		if (!includeDrafts && id.startsWith("en/") && !posts.has(id.slice(3)))
			continue;
		checked++;
		for (const issue of post.issues) issues.push({ file: post.file, ...issue });
		const translation = posts.get(`en/${id}`);
		if (!translation) continue;
		// A broken component already has a more useful syntax error.
		if (
			[...post.issues, ...translation.issues].some(
				(issue) => issue.severity === "error",
			)
		)
			continue;
		issues.push(
			...unmatchedComponents(post, translation),
			...unmatchedComponents(translation, post),
		);
	}
	return checked;
}

export function formatIssue({ file, line, severity, message }) {
	return `${file}:${line}: ${severity}: ${message}`;
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	if (args.some((arg) => arg !== "--include-drafts")) {
		console.error("Usage: pnpm check:markdown [--include-drafts]");
		process.exitCode = 2;
	} else {
		const { checked, issues } = await checkMarkdown({
			includeDrafts: args.includes("--include-drafts"),
		});
		for (const issue of issues) console.error(formatIssue(issue));
		const errors = issues.filter((issue) => issue.severity === "error").length;
		console.log(
			`Markdown ${checked} 件を検査。エラー ${errors} 件、警告 ${issues.length - errors} 件。`,
		);
		if (errors) process.exitCode = 1;
	}
}
