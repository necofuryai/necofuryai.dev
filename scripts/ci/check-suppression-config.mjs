import { posix } from "node:path";
import { createSourceIndex } from "sh-syntax/sync";
import { javascriptDataURL } from "./generated-node.mjs";
import { checkNodeWarnings } from "./node-warning-options.mjs";
import {
	parseConfig,
	projectReader,
	projectSources,
	shellFile,
	visitWorkflow,
	workflowFile,
} from "./suppression-sources.mjs";
import { checkViteLogLevel } from "./vite-log-level.mjs";
import {
	checkToolConfig,
	configSources,
	inputs,
} from "./warning-config-files.mjs";
import { moduleFile } from "./warning-module-files.mjs";
import {
	checkCommands,
	embeddedScript,
	maskedShell,
	settingIssue,
	unknownWord,
} from "./warning-options.mjs";
import { assertWarningsVisible, nodePreloads } from "./warning-policy.mjs";

function* sources(tool, reader) {
	yield* configSources(tool);
	if (!tool)
		yield* projectSources(
			(file) =>
				workflowFile.test(file) ||
				shellFile.test(file) ||
				(moduleFile(file) && !inputs.astro.includes(file)),
			reader,
		);
}

// A skipped command leaves no generated file for the runtime check. Inspect
// literal writes to known config paths without opening their destinations.
function generatedSetting(target, content, tooLarge = false) {
	if (
		typeof target !== "string" ||
		typeof content !== "string" ||
		target.includes(unknownWord) ||
		content.includes(unknownWord)
	)
		return;
	const file = posix.normalize(target);
	if (!Object.values(inputs).some((list) => list.includes(file))) return;
	if (tooLarge) return `Cannot verify oversized generated ${file}.`;
	let issue;
	const report = (_, message) => {
		issue ??= message;
	};
	try {
		if (inputs.astro.includes(file)) checkViteLogLevel(file, content, report);
		else if (inputs.pnpm.includes(file)) {
			const config = parseConfig(content);
			const { get, root } = config;
			checkPnpm(
				config,
				file === "package.json" ? get(root, "pnpm") : root,
				report,
			);
		} else checkToolConfig(file, content, report);
	} catch {
		return `Cannot verify generated ${file}. Check the configuration syntax.`;
	}
	if (issue) return `Generated ${file} — ${issue}`;
}

// Follow literal code only at an interpreter's execution site. Cap transitions
// between Node and the shell as well as the analysis within each language.
function scriptChecks(readSource) {
	let remaining = 128;
	let bytes = 1024 * 1024;
	function charge(code, depth) {
		if (depth) bytes -= Buffer.byteLength(code);
		if (depth > 8 || --remaining < 0 || bytes < 0)
			throw new RangeError("Too many nested scripts.");
	}
	function node(file, code, report, depth = 0, githubScript = false) {
		charge(code, depth);
		function nested(argv, issue, onLaunch) {
			const command = posix.basename(argv[0]);
			const relay = (_, message) => issue(message);
			if (command === "node") {
				for (const path of nodePreloads(argv.slice(1))) {
					const source = javascriptDataURL(path);
					if (source !== undefined)
						node("inline.mjs", source, relay, depth + 1);
					else onLaunch?.(["node", path]);
				}
			}
			const script = embeddedScript(command, argv);
			if (!script || script.code === unknownWord) return;
			if (command === "node") node("inline.mjs", script.code, relay, depth + 1);
			else {
				const { source, resolve } = maskedShell(script.code);
				shell(source, relay, resolve, {
					depth: depth + 1,
					args: script.args,
					onLaunch,
				});
			}
		}
		checkNodeWarnings(file, code, report, depth ? undefined : readSource, {
			checkWrite: generatedSetting,
			checkNested: nested,
			githubScript,
		});
	}
	function shell(script, report, resolve, { depth = 0, args, onLaunch } = {}) {
		charge(script, depth);
		checkCommands(script, report, resolve, {
			args,
			onLaunch,
			checkWrite: generatedSetting,
			onNodeScript(code, offset, sourceByteOffset) {
				const starts = [0];
				for (const part of code.split("\n"))
					starts.push(starts.at(-1) + Buffer.byteLength(part) + 1);
				node(
					"inline.mjs",
					code,
					(line, message) => {
						const index = starts[line - 1] ?? 0;
						report(sourceByteOffset?.(index) ?? offset + index, message);
					},
					depth + 1,
				);
			},
		});
	}
	return { node, shell };
}

function checkPnpm(config, settings, report) {
	const { get, line, entries } = config;
	for (const key of ["ignoreMissing", "allowedVersions", "allowAny"]) {
		const rule = get(settings, "peerDependencyRules", key);
		if (rule?.items?.length)
			report(
				line(rule),
				`Remove peerDependencyRules.${key} and resolve the peer dependency.`,
			);
	}
	const deprecated = get(settings, "allowedDeprecatedVersions");
	if (deprecated?.items?.length)
		report(
			line(deprecated),
			"Remove allowedDeprecatedVersions to keep deprecation warnings visible.",
		);
	const options = get(settings, "nodeOptions");
	if (options && settingIssue("NODE_OPTIONS", options.value))
		report(
			line(options),
			"Use a statically verifiable pnpm nodeOptions value that preserves Node.js warnings.",
		);
	for (const [key, value] of entries(get(settings, "extraEnv"))) {
		const issue = settingIssue(key, value?.value);
		if (issue) report(line(value), issue);
	}
}

// GitHub converts action inputs to strings. Recognize literal expressions
// without evaluating any workflow code or resolving runtime contexts.
function workflowValue(value) {
	return String(value ?? "").replace(
		/\$\{\{(?:'[^']*'|[^'}]|\}(?!\}))*\}\}/g,
		(expr) => {
			const literal =
				/^\$\{\{\s*(?:'((?:[^']|'')*)'|(true|false|0|1))\s*\}\}$/i.exec(expr);
			return literal?.[1]?.replaceAll("''", "'") ?? literal?.[2] ?? unknownWord;
		},
	);
}

function checkWorkflow(config, report, checks) {
	const { get, line, entries } = config;
	visitWorkflow(config, {
		env(vars) {
			for (const [key, value] of entries(vars)) {
				const issue = settingIssue(key, workflowValue(value?.value));
				if (issue) report(line(value), issue);
			}
		},
		step(step) {
			const action = get(step, "uses")?.value;
			if (/^actions\/github-script@/i.test(action)) {
				const script = get(step, "with", "script");
				if (typeof script?.value === "string") {
					const start = line(script);
					checks.node(
						"inline.mjs",
						workflowValue(script.value),
						(n, message) =>
							report(
								script.type === "BLOCK_LITERAL" ? start + n : start,
								message,
							),
						1,
						true,
					);
				}
			}
			if (!/^actions\/dependency-review-action@/i.test(action)) return;
			const warnOnly = get(step, "with", "warn-only");
			if (warnOnly && !/^false$/i.test(workflowValue(warnOnly.value).trim()))
				report(
					line(warnOnly),
					"Remove Dependency Review warn-only or set it to a verifiable false.",
				);
		},
		run(script, lineAt, restore) {
			checks.shell(
				script,
				(offset, message) => report(lineAt(offset), message),
				(word) => workflowValue(restore(word)),
			);
		},
	});
}

export function checkSuppressionConfig(file, source, report, readSource) {
	const checks = scriptChecks(readSource);
	if (inputs.astro.includes(file))
		checkViteLogLevel(file, source, report, readSource);
	if (moduleFile(file)) return checks.node(file, source, report);
	if (shellFile.test(file)) {
		const index = createSourceIndex(source);
		return checks.shell(source, (offset, message) =>
			report(source.slice(0, index(offset)).split("\n").length, message),
		);
	}
	if (inputs.actionlint.includes(file) || inputs.pagefind.includes(file))
		return checkToolConfig(file, source, report);
	if (!workflowFile.test(file) && !inputs.pnpm.includes(file)) return;
	const config = parseConfig(source);
	const { root, get, entries, line } = config;
	if (workflowFile.test(file)) return checkWorkflow(config, report, checks);
	if (file === "pnpm-workspace.yaml") {
		checkPnpm(config, root, report);
	} else if (file === "package.json") {
		checkPnpm(config, get(root, "pnpm"), report);
		for (const [name, script] of entries(get(root, "scripts"))) {
			if (typeof script?.value !== "string") continue;
			checks.shell(script.value, (_, message) =>
				report(line(script), `scripts.${name} — ${message}`),
			);
		}
	}
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	const tool = args[1];
	if (
		args.length &&
		(args.length !== 2 ||
			args[0] !== "--before" ||
			!Object.hasOwn(inputs, tool))
	)
		throw new Error("Expected --before actionlint, pnpm, pagefind or astro.");
	assertWarningsVisible(["node", ...process.execArgv], process.env);
	const reader = projectReader();
	// Modules and YAML anchors can be reached through multiple entry points.
	const reported = new Set();
	for (const [file, source] of sources(tool, reader)) {
		function report(line, message, origin = file) {
			const diagnostic = `${JSON.stringify(origin)}:${line}: ${message}`;
			if (reported.has(diagnostic)) return;
			reported.add(diagnostic);
			console.error(diagnostic);
			process.exitCode = 1;
		}
		try {
			checkSuppressionConfig(file, source, report, reader.read);
		} catch (error) {
			if (error instanceof RangeError) {
				report(
					1,
					"Cannot verify warning settings within the analysis limits. Simplify the configuration or imports.",
				);
				continue;
			}
			if (
				!["ParseError", "YAMLParseError", "TomlError", "SyntaxError"].includes(
					error.constructor.name,
				)
			)
				throw error;
			report(
				error.linePos?.[0]?.line ?? error.pos?.line ?? 1,
				"Could not parse configuration or shell commands. Check the syntax.",
			);
		}
	}
}
