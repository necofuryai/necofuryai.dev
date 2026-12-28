import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createSourceIndex } from "sh-syntax/sync";

// Reuse Astro's YAML parser. Keep scalar positions for both CI checks.
const fromAstro = createRequire(import.meta.resolve("astro/package.json"));
const fromYaml = createRequire(
	fromAstro.resolve("@astrojs/internal-helpers/yaml"),
);
const { isAlias, isMap, isSeq, LineCounter, parseDocument, Parser, Scalar } =
	fromYaml("yaml");

export { Parser as YamlParser };

export const workflowFile = /^\.github\/workflows\/[^/]+\.ya?ml$/;
export const shellFile = /\.(?:sh|bash)$/;

export function* projectSources(include) {
	const files = execFileSync(
		"git",
		["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
		{ encoding: "utf8" },
	);
	for (const file of files.split("\0")) {
		if (!include(file) || file === "pnpm-lock.yaml") continue;
		if (/^(?:docs|src\/content|\.claude|\.agents)\//.test(file)) continue;
		if (/(?:^|\/)\.(?:env|dev\.vars|site-assets)(?:[./]|$)/.test(file))
			continue;
		if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) continue;
		yield [file, readFileSync(file, "utf8").replace(/^\uFEFF/, "")];
	}
}

export function parseConfig(source) {
	const counter = new LineCounter();
	const doc = parseDocument(source, { lineCounter: counter });
	if (doc.errors.length) throw doc.errors[0];
	// Resolve only the paths being inspected, without expanding the whole tree.
	function get(node, ...keys) {
		let value = isAlias(node) ? node.resolve(doc) : node;
		for (const key of keys) {
			if (!isMap(value)) return;
			value = get(value.get(key, true));
		}
		return value;
	}
	function entries(node) {
		if (!isMap(node)) return [];
		return node.items.map(({ key, value }) => [get(key)?.value, get(value)]);
	}
	const line = (node) => counter.linePos(node.range[0]).line;
	return { root: doc.contents, get, entries, line, source, counter };
}

function visitRun({ source, line, counter }, run, visit) {
	// Mask Actions expressions without treating quoted braces as delimiters.
	const script = run.value.replace(
		/\$\{\{(?:'[^']*'|[^'}]|\}(?!\}))*\}\}/g,
		(expr) => expr.replace(/[^\n]/g, "_"),
	);
	const start = line(run);
	const index = createSourceIndex(script);
	visit(script, (offset) => {
		const prefix = run.value.slice(0, index(offset));
		if (run.type === Scalar.BLOCK_LITERAL)
			return start + prefix.split("\n").length;
		if (run.type === Scalar.BLOCK_FOLDED) {
			// Folding changes whitespace but preserves all other characters.
			const body = source.indexOf("\n", run.range[0]) + 1;
			const before = prefix.replace(/\s/g, "").length;
			const chars = source.slice(body, run.range[1]).matchAll(/\S/g);
			const match = [...chars][before];
			if (match) return counter.linePos(body + match.index).line;
		}
		// Quoted YAML can encode several shell lines on one source line.
		return start;
	});
}

export function visitWorkflow(config, { env, step, run }) {
	const { root, get, entries } = config;
	const defaultShell = (node) => get(node, "defaults", "run", "shell")?.value;
	env?.(get(root, "env"));
	for (const [, job] of entries(get(root, "jobs"))) {
		env?.(get(job, "env"));
		const runner = get(job, "runs-on", "labels") ?? get(job, "runs-on");
		const labels = isSeq(runner) ? runner.items : [runner];
		const windows = labels.some((label) =>
			/^windows(?:-|$)/i.test(get(label)?.value),
		);
		const shell =
			defaultShell(job) ?? defaultShell(root) ?? (windows ? "pwsh" : "bash");
		for (const item of get(job, "steps")?.items ?? []) {
			env?.(get(item, "env"));
			step?.(item);
			const script = get(item, "run");
			if (typeof script?.value !== "string") continue;
			const interpreter = get(item, "shell")?.value ?? shell;
			if (/^(?:\S*\/)?(?:bash|sh)(?:\s|$)/.test(interpreter))
				visitRun(config, script, run);
		}
	}
}
