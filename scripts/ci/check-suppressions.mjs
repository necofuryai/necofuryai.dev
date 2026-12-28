import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createSourceIndex, parse as parseShell, walk } from "sh-syntax/sync";
import { parse as parseSvelte } from "svelte/compiler";
import ts from "typescript";

// Use the parsers already installed with Astro and sanitize-html.
const requireFromAstro = createRequire(
	import.meta.resolve("astro/package.json"),
);
const requireFromSanitizer = createRequire(
	import.meta.resolve("sanitize-html"),
);
const requireFromYaml = createRequire(
	requireFromAstro.resolve("@astrojs/internal-helpers/yaml"),
);
const {
	isAlias,
	isMap,
	isSeq,
	LineCounter,
	parseDocument: parseYaml,
	Parser,
	Scalar,
} = requireFromYaml("yaml");
const sourceFile =
	/\.(?:[cm]?[jt]s|[jt]sx|astro|svelte|html|css|jsonc?|ya?ml)$/;
const shellFile = /\.(?:sh|bash)$/;
const workflowFile = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const marker = /(?:biome|svelte)-ignore|@ts-(?:ignore|expect-error|nocheck)/i;
const biomeDirective = /^biome-ignore(?:-all|-start|-end)?(?=\s|:|$)/;
const svelteDirective = /^svelte-ignore(?=\s|$)/;
const lineBreak = /\r\n?|[\n\u2028\u2029]/;

// TypeScript matches the two line directives by prefix, even without
// whitespace before the reason. The file pragma is case-insensitive.
function isTypeScriptSuppression(comment, line) {
	// The outer comment delimiters are already stripped. Account for ///
	// directives and the leading stars on lines inside block comments.
	const text = comment.startsWith("//")
		? line.replace(/^\//, "").trimStart()
		: line.trimStart().replace(/^[*/]+\s*/, "");
	return (
		/^@ts-(?:ignore|expect-error)/.test(text) ||
		/^@ts-nocheck(?=\s|:|$)/i.test(text)
	);
}

// Inspect trivia between tokens. Scanning for comment delimiters in the raw
// text would also flag strings, regular expressions and template literals.
function scriptComments(source, filename, report) {
	const file = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest);
	const checkTypeScript = !/\.jsonc?$/.test(filename);
	const comment = (start, end) => report(start, end, checkTypeScript);
	function visit(node) {
		if (ts.isJSDoc(node) || ts.isJsxText(node)) return;
		if (ts.isToken(node)) {
			ts.forEachLeadingCommentRange(source, node.pos, comment);
			ts.forEachTrailingCommentRange(source, node.pos, comment);
			return;
		}
		for (const child of node.getChildren(file)) visit(child);
	}
	visit(file);
}

function styleComments(source, report) {
	// Skip quoted CSS strings, including escaped quotes and line continuations.
	const tokens =
		/"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\/\*[\s\S]*?\*\//g;
	for (const match of source.matchAll(tokens)) {
		if (match[0].startsWith("/*"))
			report(match.index, match.index + match[0].length);
	}
}

function yamlComments(source, report) {
	// Walk the tokens so a # inside a block scalar (e.g. a workflow run
	// command) stays part of the string, even at the beginning of a line.
	function visit(token) {
		if (!token || typeof token !== "object") return;
		if (token.type === "comment")
			report(token.offset, token.offset + token.source.length);
		for (const child of Object.values(token)) visit(child);
	}
	for (const token of new Parser().parse(source)) visit(token);
}

// A directive can contain several key=value pairs. Skip complete values,
// including quoted paths, so "disable=" in a value or a reason is harmless.
const shellcheckDisable =
	/^\s*shellcheck\s+(?:[a-z-]+=(?:"[^"]*"\s*|'[^']*'\s*|[^\s'"]\S*\s+))*disable=/;

function shellSuppressions(script, report) {
	if (!script.includes("shellcheck") || !script.includes("disable=")) return;
	const ast = parseShell(script, { keepComments: true });
	walk(ast, (node) => {
		if (node.type === "Comment" && shellcheckDisable.test(node.text))
			report(node.hash);
	});
}

function runSuppressions(run, source, lineCounter, lines) {
	// Keep source positions while masking Actions expressions, including
	// string literals that contain the closing braces.
	const script = run.value.replace(
		/\$\{\{(?:'[^']*'|[^'}]|\}(?!\}))*\}\}/g,
		(expr) => expr.replace(/[^\n]/g, "_"),
	);
	const start = lineCounter.linePos(run.range[0]).line;
	shellSuppressions(script, ({ line, offset }) => {
		if (run.type === Scalar.BLOCK_LITERAL) {
			lines.add(start + line);
		} else if (run.type === Scalar.BLOCK_FOLDED) {
			// Folding changes line breaks but preserves the order of # signs.
			const body = source.indexOf("\n", run.range[0]) + 1;
			const index = createSourceIndex(script)(offset);
			const before = run.value.slice(0, index).split("#").length - 1;
			const hashes = source.slice(body, run.range[1]).matchAll(/#/g);
			lines.add(lineCounter.linePos(body + [...hashes][before].index).line);
		} else {
			// Quoted YAML can encode several shell lines on one source line.
			lines.add(start);
		}
	});
}

function workflowSuppressions(source, lines) {
	const lineCounter = new LineCounter();
	const doc = parseYaml(source, { lineCounter });
	if (doc.errors.length) throw doc.errors[0];

	// Resolve aliases only along the path to a run step. Keep scalar positions
	// so diagnostics point to the original script, even when it is reused.
	const resolve = (node) => (isAlias(node) ? node.resolve(doc) : node);
	function get(node, ...keys) {
		let value = resolve(node);
		for (const key of keys) {
			if (!isMap(value)) return;
			value = resolve(value.get(key, true));
		}
		return value;
	}
	const defaultShell = (node) => get(node, "defaults", "run", "shell")?.value;
	for (const { value: job } of get(doc.contents, "jobs")?.items ?? []) {
		const runner = get(job, "runs-on", "labels") ?? get(job, "runs-on");
		const labels = isSeq(runner) ? runner.items : [runner];
		const windows = labels.some((label) =>
			/^windows(?:-|$)/i.test(resolve(label)?.value),
		);
		const shell =
			defaultShell(job) ??
			defaultShell(doc.contents) ??
			(windows ? "pwsh" : "bash");
		for (const step of get(job, "steps")?.items ?? []) {
			const run = get(step, "run");
			if (typeof run?.value !== "string") continue;
			const interpreter = get(step, "shell")?.value ?? shell;
			if (!/^(?:\S*\/)?(?:bash|sh)(?:\s|$)/.test(interpreter)) continue;

			runSuppressions(run, source, lineCounter, lines);
		}
	}
}

function embeddedComments(source, start, end, name, type, report) {
	const text = source.slice(start, end);
	const nested = (from, to, script) => report(start + from, start + to, script);
	if (name === "style") styleComments(text, nested);
	else if (
		!type ||
		/^(?:module|(?:text|application)\/(?:java|ecma)script)$/i.test(type.trim())
	) {
		scriptComments(text, "script.js", nested);
	}
}

function htmlComments(source, report) {
	const { parseDocument } = requireFromSanitizer("htmlparser2");
	const document = parseDocument(source, {
		withStartIndices: true,
		withEndIndices: true,
		decodeEntities: false,
	});
	function visit(node) {
		if (node.type === "comment") report(node.startIndex, node.endIndex + 1);
		if (node.type === "script" || node.type === "style") {
			for (const child of node.children) {
				embeddedComments(
					source,
					child.startIndex,
					child.endIndex + 1,
					node.name,
					node.attribs.type,
					report,
				);
			}
			return;
		}
		for (const child of node.children ?? []) visit(child);
	}
	visit(document);
}

function componentComments(source, filename, report) {
	const svelte = filename.endsWith(".svelte");
	const ast = svelte
		? parseSvelte(source, { modern: true, filename })
		: requireFromAstro("@astrojs/compiler-rs").parse(source).ast;
	const rawScripts = [];

	function visit(node) {
		if (!node || typeof node !== "object") return;
		if (
			node.type === "Comment" ||
			node.type === "AstroComment" ||
			node.type === "CSSComment"
		) {
			report(node.start, node.end, svelte && node.type === "Comment");
			return;
		}
		const name =
			node.type === "RegularElement"
				? node.name
				: node.openingElement?.name.name;
		if (name === "style" || name === "script") {
			const type = node.attributes?.find((a) => a.name === "type")?.value?.[0]
				?.data;
			for (const child of node.fragment?.nodes ?? node.children) {
				if (child.type !== "Text" && child.type !== "JSXText") continue;
				// Astro parses JS as AstroScript. Plain text script bodies can
				// also appear in ast.comments, but they are data, not JS.
				if (!svelte && name === "script") rawScripts.push(child);
				else
					embeddedComments(source, child.start, child.end, name, type, report);
			}
		}
		for (const value of Object.values(node)) visit(value);
	}

	visit(ast);
	for (const { start, end } of ast.comments) {
		if (!rawScripts.some((node) => node.start <= start && end <= node.end))
			report(start, end, true);
	}
}

export function suppressionLines(filename, source) {
	const shell = shellFile.test(filename);
	const workflow = workflowFile.test(filename);
	if (!shell && !workflow && !marker.test(source)) return [];
	const lines = new Set();
	function report(start, end, checkTypeScript = false) {
		const comment = source.slice(start, end);
		if (!marker.test(comment)) return;
		const body = comment
			.replace(/^(?:\/\/|\/\*|<!--|#)/, "")
			.replace(/(?:\*\/|-->)$/, "");
		const first = source.slice(0, start).split(lineBreak).length;
		// Svelte reads a directive only at the start of a comment. Biome
		// also accepts directives on later lines of a block comment.
		let atStart = true;
		for (const [i, line] of body.split(lineBreak).entries()) {
			const trimmed = line.trimStart();
			if (!trimmed) continue;
			const text = comment.startsWith("/*")
				? trimmed.replace(/^\*+\s*/, "")
				: trimmed;
			if (
				(atStart && svelteDirective.test(trimmed)) ||
				biomeDirective.test(text) ||
				(checkTypeScript && isTypeScriptSuppression(comment, line))
			) {
				lines.add(first + i);
			}
			atStart = false;
		}
	}
	if (shell) shellSuppressions(source, ({ line }) => lines.add(line));
	else if (/\.(?:astro|svelte)$/.test(filename))
		componentComments(source, filename, report);
	else if (filename.endsWith(".html")) htmlComments(source, report);
	else if (filename.endsWith(".css")) styleComments(source, report);
	else if (/\.ya?ml$/.test(filename)) {
		if (workflow) workflowSuppressions(source, lines);
		if (marker.test(source)) yamlComments(source, report);
	} else scriptComments(source, filename, report);
	return [...lines].sort((a, b) => a - b);
}

if (import.meta.main) {
	const files = execFileSync(
		"git",
		["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
		{ encoding: "utf8" },
	);
	for (const file of files.split("\0")) {
		if (
			(!sourceFile.test(file) && !shellFile.test(file)) ||
			file === "pnpm-lock.yaml" ||
			/^(?:docs|src\/content|\.claude|\.agents)\//.test(file)
		)
			continue;
		if (/(?:^|\/)\.(?:env|dev\.vars|site-assets)(?:[./]|$)/.test(file))
			continue;
		if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) continue;
		const source = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
		for (const line of suppressionLines(file, source)) {
			console.error(
				`${JSON.stringify(file)}:${line}: Biome, Svelte, TypeScript and ShellCheck suppression comments are not allowed. Fix the underlying diagnostic.`,
			);
			process.exitCode = 1;
		}
	}
}
