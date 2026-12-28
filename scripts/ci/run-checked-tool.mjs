import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { checkToolConfig, configSources } from "./warning-config-files.mjs";
import { assertWarningsVisible } from "./warning-policy.mjs";

// Pass the exact checked arguments to the tool, including options that
// pnpm appended after expanding the package script. Never invoke a shell.
const [tool, ...args] = process.argv.slice(2);
if (tool !== "pagefind" && tool !== "actionlint")
	throw new Error("Expected pagefind or actionlint.");
assertWarningsVisible(["node", ...process.execArgv], process.env);
assertWarningsVisible([tool, ...args], process.env);
if (
	tool === "actionlint" &&
	args.some((arg) => /^--?config-file(?:=|$)/.test(arg))
)
	throw new Error("Use the checked actionlint config under .github.");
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
const executable =
	tool === "actionlint"
		? join(process.env.RUNNER_TEMP, "actionlint")
		: "pagefind";
const result = spawnSync(executable, args, { stdio: "inherit" });
if (result.error)
	throw new Error(`Could not start ${tool} (${result.error.code}).`);
process.exitCode = result.status ?? 1;
