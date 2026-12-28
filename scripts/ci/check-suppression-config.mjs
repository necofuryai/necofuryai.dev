import { createRequire } from "node:module";
import { createSourceIndex } from "sh-syntax/sync";
import {
	parseConfig,
	projectSources,
	shellFile,
	visitWorkflow,
	workflowFile,
} from "./suppression-sources.mjs";
import { checkViteLogLevel } from "./vite-log-level.mjs";
import { checkCommands, environmentIssue } from "./warning-options.mjs";

const actionlint = /^\.github\/actionlint\.ya?ml$/;
const pagefind = /^pagefind\.(?:ya?ml|json|toml)$/;
const vite = /^(?:astro|vite)\.config\.[cm]?[jt]s$/;

function isConfig(file) {
	return (
		file === "package.json" ||
		file === "pnpm-workspace.yaml" ||
		[workflowFile, shellFile, actionlint, pagefind, vite].some((pattern) =>
			pattern.test(file),
		)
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
	if (environmentIssue("NODE_OPTIONS", options?.value))
		report(
			line(options),
			"Do not suppress Node.js warnings via pnpm nodeOptions.",
		);
	for (const [key, value] of entries(get(settings, "extraEnv"))) {
		const issue = environmentIssue(key, value?.value);
		if (issue) report(line(value), issue);
	}
}

// GitHub converts action inputs to strings. Recognize literal expressions
// without evaluating any workflow code or resolving runtime contexts.
function workflowValue(node) {
	const text = String(node?.value ?? "").trim();
	const literal =
		/^\$\{\{\s*(?:'((?:[^']|'')*)'|(true|false|0|1))\s*\}\}$/i.exec(text);
	return literal?.[1]?.replaceAll("''", "'") ?? literal?.[2] ?? text;
}

function checkWorkflow(config, report) {
	const { get, line, entries } = config;
	visitWorkflow(config, {
		env(vars) {
			for (const [key, value] of entries(vars)) {
				const issue = environmentIssue(key, workflowValue(value));
				if (issue) report(line(value), issue);
			}
		},
		step(step) {
			const action = get(step, "uses")?.value;
			if (!/^actions\/dependency-review-action@/i.test(action)) return;
			const warnOnly = get(step, "with", "warn-only");
			if (/^true$/i.test(workflowValue(warnOnly).trim()))
				report(
					line(warnOnly),
					"Remove warn-only from Dependency Review so findings can fail CI.",
				);
		},
		run(script, lineAt) {
			checkCommands(script, (offset, message) =>
				report(lineAt(offset), message),
			);
		},
	});
}

export function checkSuppressionConfig(file, source, report) {
	if (!isConfig(file)) return;
	if (vite.test(file)) return checkViteLogLevel(file, source, report);
	if (shellFile.test(file)) {
		const index = createSourceIndex(source);
		return checkCommands(source, (offset, message) =>
			report(source.slice(0, index(offset)).split("\n").length, message),
		);
	}
	if (file === "pagefind.toml") {
		const fromAstro = createRequire(import.meta.resolve("astro/package.json"));
		if (fromAstro("smol-toml").parse(source).silent === true)
			report(
				1,
				"Use quiet instead of silent to keep Pagefind warnings visible.",
			);
		return;
	}
	const config = parseConfig(source);
	const { root, get, entries, line } = config;
	if (workflowFile.test(file)) return checkWorkflow(config, report);
	if (actionlint.test(file)) {
		for (const [, settings] of entries(get(root, "paths"))) {
			const ignore = get(settings, "ignore");
			if (ignore?.items?.length)
				report(
					line(ignore),
					"Remove actionlint paths.*.ignore and fix the workflow.",
				);
		}
	} else if (pagefind.test(file)) {
		const silent = get(root, "silent");
		if (/^true$/i.test(silent?.value))
			report(
				line(silent),
				"Use quiet instead of silent to keep Pagefind warnings visible.",
			);
	} else if (file === "pnpm-workspace.yaml") {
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
	for (const [file, source] of projectSources(isConfig)) {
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
			report(
				error.linePos?.[0]?.line ?? error.pos?.line ?? 1,
				"Could not parse configuration or shell commands. Check the syntax.",
			);
		}
	}
}
