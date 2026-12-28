import { createSourceIndex } from "sh-syntax/sync";
import {
	parseConfig,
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
import {
	checkCommands,
	settingIssue,
	unknownWord,
} from "./warning-options.mjs";
import { assertWarningsVisible } from "./warning-policy.mjs";

function* sources(tool) {
	yield* configSources(tool);
	if (!tool)
		yield* projectSources(
			(file) => workflowFile.test(file) || shellFile.test(file),
		);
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

function checkWorkflow(config, report) {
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
			if (!/^actions\/dependency-review-action@/i.test(action)) return;
			const warnOnly = get(step, "with", "warn-only");
			if (warnOnly && !/^false$/i.test(workflowValue(warnOnly.value).trim()))
				report(
					line(warnOnly),
					"Remove Dependency Review warn-only or set it to a verifiable false.",
				);
		},
		run(script, lineAt, restore) {
			checkCommands(
				script,
				(offset, message) => report(lineAt(offset), message),
				(word) => workflowValue(restore(word)),
			);
		},
	});
}

export function checkSuppressionConfig(file, source, report) {
	if (inputs.astro.includes(file))
		return checkViteLogLevel(file, source, report);
	if (shellFile.test(file)) {
		const index = createSourceIndex(source);
		return checkCommands(source, (offset, message) =>
			report(source.slice(0, index(offset)).split("\n").length, message),
		);
	}
	if (inputs.actionlint.includes(file) || inputs.pagefind.includes(file))
		return checkToolConfig(file, source, report);
	if (!workflowFile.test(file) && !inputs.pnpm.includes(file)) return;
	const config = parseConfig(source);
	const { root, get, entries, line } = config;
	if (workflowFile.test(file)) return checkWorkflow(config, report);
	if (file === "pnpm-workspace.yaml") {
		checkPnpm(config, root, report);
	} else if (file === "package.json") {
		checkPnpm(config, get(root, "pnpm"), report);
		for (const [name, script] of entries(get(root, "scripts"))) {
			if (typeof script?.value !== "string") continue;
			checkCommands(script.value, (_, message) =>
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
	for (const [file, source] of sources(tool)) {
		// An anchored YAML setting can be reused by many jobs or steps.
		const reported = new Set();
		function report(line, message) {
			const diagnostic = `${JSON.stringify(file)}:${line}: ${message}`;
			if (reported.has(diagnostic)) return;
			reported.add(diagnostic);
			console.error(diagnostic);
			process.exitCode = 1;
		}
		try {
			checkSuppressionConfig(file, source, report);
		} catch (error) {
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
