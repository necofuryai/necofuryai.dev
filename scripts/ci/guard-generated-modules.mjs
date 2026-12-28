import { mkdirSync, realpathSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { basename, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { moduleFile } from "./warning-module-files.mjs";
import { assertWarningsVisible } from "./warning-policy.mjs";

// The pnpm launcher owns a private directory. Never write module source,
// arguments or environment values there, even if a child swallows an error.
const directory = process.env.CI_WARNING_CHECK_DIR;
function mark(name) {
	if (!directory) return;
	if (
		!isAbsolute(directory) ||
		!/^ci-warning-check-[a-zA-Z0-9]{6}$/.test(basename(directory))
	)
		throw new Error("Invalid warning check directory.");
	try {
		mkdirSync(join(directory, name));
	} catch (error) {
		if (error.code !== "EEXIST")
			throw new Error("Could not record warning check status.");
	}
}
function fail(message) {
	process.exitCode = 1;
	mark("failed");
	process.stderr.write(`Warning check failed. ${message}\n`);
	// A data: URL in an import stack can contain the entire generated program.
	const error = new Error("Warning check failed.");
	error.stack = error.message;
	throw error;
}

function checkProcess() {
	try {
		assertWarningsVisible(["node", ...process.execArgv], process.env);
	} catch (error) {
		fail(error.message);
	}
	if (process.noDeprecation) fail("Keep Node.js deprecations visible.");
}
checkProcess();
// pnpm itself can be a Node process. It must not count as the checked script.
if (
	directory &&
	process.env.npm_lifecycle_event === process.env.CI_WARNING_CHECK_TASK
)
	mark("active");
process.once("exit", () => {
	if (!process.exitCode) checkProcess();
});

// Lazy loading keeps pnpm and third-party tools that load no project modules
// cheap. registerHooks is synchronous, as is require(esm) on supported Node.
const require = createRequire(import.meta.url);
const roots = [directory ? process.env.CI_WARNING_CHECK_ROOT : process.cwd()];
if (
	process.env.GITHUB_ACTIONS === "true" &&
	isAbsolute(process.env.RUNNER_TEMP ?? "")
)
	// File URLs are canonical, but RUNNER_TEMP can be a symlink on macOS.
	roots.push(realpathSync(process.env.RUNNER_TEMP));
let checking = false;
let budget = 16 * 1024 * 1024;
function inspect(file, source) {
	if (source == null) return;
	const size = Buffer.byteLength(source);
	budget -= size;
	if (size > 2 * 1024 * 1024 || budget < 0)
		fail("Generated code exceeds the analysis limit.");
	let issue;
	checking = true;
	try {
		const {
			checkSuppressionConfig,
		} = require("./check-suppression-config.mjs");
		const text =
			typeof source === "string"
				? source
				: Buffer.from(source).toString("utf8");
		checkSuppressionConfig(file, text, (line, message) => {
			issue ??= `Generated module, line ${line}. ${message}`;
		});
	} catch {
		issue = "Could not verify the generated module.";
	} finally {
		checking = false;
	}
	if (issue) fail(issue);
}

registerHooks({
	load(url, context, nextLoad) {
		const result = nextLoad(url, context);
		if (
			checking ||
			!/^(?:commonjs|module)(?:-typescript)?$/.test(result.format)
		)
			return result;
		if (url.startsWith("data:")) inspect("inline.mjs", result.source);
		else if (url.startsWith("file:")) {
			const path = fileURLToPath(url);
			for (const root of roots) {
				const file = relative(root, path).split(sep).join("/");
				if (file.startsWith("../") || isAbsolute(file)) continue;
				if (moduleFile(file)) inspect(file, result.source);
				break;
			}
		}
		return result;
	},
});

if (
	process.execArgv.some((arg) => /^(?:-e|-p|--eval|--print)(?:=|$)/.test(arg))
) {
	const { embeddedScript } = require("./warning-options.mjs");
	const script = embeddedScript("node", ["node", ...process.execArgv]);
	if (script) inspect("inline.mjs", script.code);
}
