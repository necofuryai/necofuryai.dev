import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { createSourceIndex } from "sh-syntax/sync";
import { isSeq, Scalar } from "./warning-config-files.mjs";

export { parseConfig, YamlParser } from "./warning-config-files.mjs";

export const workflowFile =
	/^\.github\/(?:workflows\/[^/]+|actions\/(?:[^/]+\/)*action)\.ya?ml$/;
export const shellFile = /\.(?:sh|bash)$/;

function projectFiles() {
	const args = ["ls-files", "-z", "--cached", "--others", "--exclude-standard"];
	// The Actions job container can run as a different user from the checkout
	// owner. Trust just its workspace for this Git invocation.
	const cwd = process.cwd();
	if (
		process.env.GITHUB_ACTIONS === "true" &&
		process.env.GITHUB_WORKSPACE === cwd
	)
		args.unshift("-c", `safe.directory=${cwd}`);
	const files = execFileSync("git", args, { encoding: "utf8" });
	return new Set(
		files
			.split("\0")
			.filter(
				(file) =>
					file &&
					file !== "pnpm-lock.yaml" &&
					!/^(?:docs|src\/content|\.claude|\.agents|src\/assets|public\/(?:og|favicon))\//.test(
						file,
					) &&
					!/(?:^|\/)\.(?:env|dev\.vars|site-assets)(?:[./]|$)/.test(file),
			),
	);
}

// Resolve imports only within the same Git-visible source set as the CLI.
// A tracked directory may have been replaced by a symlink in the worktree.
export function projectReader() {
	let files;
	const cache = new Map();
	function names() {
		files ??= projectFiles();
		return files;
	}
	function read(file) {
		if (!names().has(file)) return;
		if (cache.has(file)) return cache.get(file);
		const parts = file.split("/");
		for (let i = 1; i < parts.length; i++) {
			if (
				!lstatSync(parts.slice(0, i).join("/"), {
					throwIfNoEntry: false,
				})?.isDirectory()
			)
				return;
		}
		if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) return;
		const source = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
		cache.set(file, source);
		return source;
	}
	return { names, read };
}

export function* projectSources(include, reader = projectReader()) {
	for (const file of reader.names()) {
		if (!include(file)) continue;
		const source = reader.read(file);
		if (source !== undefined) yield [file, source];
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
	const jobs = entries(get(root, "jobs")).map(([, job]) => job);
	const runs = get(root, "runs");
	if (get(runs, "using")?.value === "composite") jobs.push(runs);
	for (const job of jobs) {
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
