import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { createSourceIndex } from "sh-syntax/sync";
import { isSeq, Scalar } from "./warning-config-files.mjs";

export { parseConfig, YamlParser } from "./warning-config-files.mjs";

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

// Actions expands expressions before the shell runs. Parse with opaque tokens
// so expressions cannot inject shell syntax into the checker. Keep UTF-16
// lengths unchanged for mapping shell byte offsets back to the YAML.
function visitRun({ source, line, counter }, run, visit) {
	const expressions = [];
	const script = run.value.replace(
		/\$\{\{(?:'[^']*'|[^'}]|\}(?!\}))*\}\}/g,
		(expr) => {
			const token = `\uE000${expressions.length}\uE001`;
			expressions.push(expr);
			return token.padEnd(expr.length, "\uE002");
		},
	);
	const restore = (word) =>
		word.replace(
			/\uE000(\d+)\uE001\uE002*/g,
			(token, i) => expressions[i] ?? token,
		);
	const start = line(run);
	const index = createSourceIndex(script);
	function lineAt(offset) {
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
	}
	visit(script, lineAt, restore);
}

export function visitWorkflow(config, { env, step, run }) {
	const { root, get, entries } = config;
	const defaultShell = (node) => get(node, "defaults", "run", "shell")?.value;
	env?.(get(root, "env"));
	for (const [, job] of entries(get(root, "jobs"))) {
		env?.(get(job, "env"));
		env?.(get(job, "container", "env"));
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
