import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkToolConfig, configSources } from "./warning-config-files.mjs";
import { assertWarningsVisible } from "./warning-policy.mjs";

// Pass the exact checked arguments to the tool, including options that
// pnpm appended after expanding the package script. Never invoke a shell.
const [tool, ...args] = process.argv.slice(2);
if (!["pagefind", "actionlint", "pnpm"].includes(tool))
	throw new Error("Expected pagefind, actionlint or pnpm.");
assertWarningsVisible(["node", ...process.execArgv], process.env);
assertWarningsVisible([tool, ...args], process.env);
if (
	tool === "actionlint" &&
	args.some((arg) => /^--?config-file(?:=|$)/.test(arg))
)
	throw new Error("Use the checked actionlint config under .github.");
function checkConfig() {
	for (const [file, source] of configSources(tool)) {
		const issues = [];
		try {
			checkToolConfig(file, source, (line, message) =>
				issues.push(`${file}:${line}: ${message}`),
			);
		} catch {
			throw new Error(`Could not parse ${file}.`);
		}
		if (issues.length) throw new Error(issues.join("\n"));
	}
}

function runPnpm() {
	if (
		![
			"check",
			"type-check",
			"check:worker",
			"test:worker",
			"test:unit",
			"build",
			"test:ui",
		].includes(args[0])
	)
		throw new Error("Expected a checked project script.");
	const directory = mkdtempSync(join(tmpdir(), "ci-warning-check-"));
	try {
		// An absolute URL remains valid when a child changes its working directory.
		const preload = new URL("guard-generated-modules.mjs", import.meta.url);
		// Validate and pass the same immutable environment, preserving existing
		// Node options as well as rejecting suppressions supplied by the caller.
		const env = Object.freeze({
			...process.env,
			CI_WARNING_CHECK_DIR: directory,
			CI_WARNING_CHECK_TASK: args[0],
			CI_WARNING_CHECK_ROOT: process.cwd(),
			NODE_OPTIONS: [`--import=${preload.href}`, process.env.NODE_OPTIONS]
				.filter(Boolean)
				.join(" "),
		});
		assertWarningsVisible(["pnpm", ...args], env);
		const result = spawnSync(
			"pnpm",
			["--config.verify-deps-before-run=error", "run", ...args],
			{ stdio: "inherit", env },
		);
		if (existsSync(join(directory, "failed")))
			throw new Error(
				"A Node.js process suppressed warnings or its modules could not be checked.",
			);
		if (result.status === 0 && !existsSync(join(directory, "active")))
			throw new Error("Node.js warning checks did not run.");
		return result;
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

if (tool !== "pnpm") checkConfig();
const executable =
	tool === "actionlint"
		? join(process.env.RUNNER_TEMP, "actionlint")
		: "pagefind";
const result =
	tool === "pnpm"
		? runPnpm()
		: spawnSync(executable, args, { stdio: "inherit" });
if (result.error)
	throw new Error(`Could not start ${tool} (${result.error.code}).`);
process.exitCode = result.status ?? 1;
