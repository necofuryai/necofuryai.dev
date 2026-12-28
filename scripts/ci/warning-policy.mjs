import { basename } from "node:path";

// Shared with the pre-install check. A real argv or environment entry cannot
// contain NUL, so the static check can mark unresolved fragments unambiguously.
export const unknownWord = "\0";

// Only inspect the warning controls. Never log arguments or environment values.
export function assertWarningsVisible(argv, env) {
	for (const name of warningEnvironmentKeys) {
		const issue = environmentIssue(name, env[name]);
		if (issue) throw new Error(issue);
	}
	const issue = commandIssue(argv);
	if (issue) throw new Error(issue);
}

function allowsAstroWarnings(logger, depth = 0) {
	if (!logger) return true;
	if (depth > 8) return false;
	if (logger.entrypoint === "astro/logger/compose")
		return logger.config?.loggers?.some((entry) =>
			allowsAstroWarnings(entry, depth + 1),
		);
	if (
		![
			"astro/logger/node",
			"astro/logger/json",
			"astro/logger/console",
		].includes(logger.entrypoint)
	)
		return true;
	return !["error", "silent"].includes(logger.config?.level);
}

export function checkAstroWarnings({ config }) {
	// Astro later defaults Vite's internal build logLevel to "error", even
	// when its own logger is showing warnings. Inspect the user config here.
	const level = config.vite?.logLevel;
	if (level !== undefined && level !== "info" && level !== "warn")
		throw new Error("Keep Vite warnings visible. Use logLevel info or warn.");
	if (!allowsAstroWarnings(config.logger))
		throw new Error(
			"Keep at least one Astro logger at warning level or above.",
		);
	assertWarningsVisible(["node", ...process.execArgv], process.env);
}

export const warningEnvironmentKeys = [
	"NODE_OPTIONS",
	"NODE_NO_WARNINGS",
	"PNPM_CONFIG_NODE_OPTIONS",
	"SHELLCHECK_OPTS",
	"PAGEFIND_SILENT",
	"WRANGLER_LOG",
];

const nodeSuppression =
	/^--(?:no[-_]warnings|no[-_]deprecation|disable[-_]warning)(?:=|$)/;

export function environmentIssue(key, value) {
	if (!warningEnvironmentKeys.includes(key)) return;
	const text = String(value).trim();
	if (text.includes(unknownWord))
		return `Use a statically verifiable value for ${key}.`;
	if (key === "NODE_NO_WARNINGS" && text === "1")
		return "Remove NODE_NO_WARNINGS=1 to keep Node.js warnings visible.";
	if (key === "NODE_OPTIONS" || key === "PNPM_CONFIG_NODE_OPTIONS") {
		if (
			text
				.replaceAll('"', "")
				.split(/\s+/)
				.some((arg) => nodeSuppression.test(arg))
		)
			return `Do not suppress Node.js warnings via ${key}.`;
	}
	if (
		key === "SHELLCHECK_OPTS" &&
		/(?:^|\s)(?:-[ei]|--(?:exclude|include)(?:=|\s)|(?:-S\s*|--severity[=\s]+)(?:error|warning|info)\b)/.test(
			text,
		)
	)
		return "Do not filter actionlint diagnostics via SHELLCHECK_OPTS.";
	if (key === "PAGEFIND_SILENT" && /^(?:true|1)$/i.test(text))
		return "Use PAGEFIND_QUIET instead of PAGEFIND_SILENT.";
	if (key === "WRANGLER_LOG" && /^(?:error|none)$/i.test(text))
		return "Set WRANGLER_LOG to warn or a more verbose level.";
}

export function assignmentIssue(text) {
	const equals = text.indexOf("=");
	if (equals > 0)
		return environmentIssue(text.slice(0, equals), text.slice(equals + 1));
}

// A separate flag value (e.g. --test-concurrency 2) isn't the script name.
export const nodeValueFlags = new Set([
	"-e",
	"-p",
	"-r",
	"-C",
	"--eval",
	"--print",
	"--require",
	"--import",
	"--loader",
	"--experimental-loader",
	"--conditions",
	"--env-file",
	"--env-file-if-exists",
	"--input-type",
	"--title",
	"--test-concurrency",
	"--test-reporter",
	"--test-reporter-destination",
	"--test-name-pattern",
	"--test-skip-pattern",
	"--test-shard",
	"--test-timeout",
	"--test-isolation",
]);

export function* nodePreloads(args) {
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === "--" || arg === "-" || !arg.startsWith("-")) break;
		const flag = arg.split("=", 1)[0].replaceAll("_", "-");
		if (!nodeValueFlags.has(flag)) continue;
		const value = arg.includes("=") ? arg.slice(flag.length + 1) : args[++i];
		if (value && ["--import", "--require", "-r"].includes(flag)) yield value;
	}
}

// An unresolved flag name can introduce a suppression. A path or a value
// attached to an unrelated flag cannot change that flag's name.
function dynamicFlag(arg) {
	const [name] = arg.split("=", 1);
	return (
		name.includes(unknownWord) &&
		(name.startsWith("-") ||
			(name.startsWith(unknownWord) && !/[/.]/.test(name)))
	);
}

// Stop at the entry point. Arguments following it belong to the script.
function nodeIssue(args) {
	let inlineScript = false;
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (dynamicFlag(arg) && (!inlineScript || arg.startsWith("-")))
			return "Use statically verifiable Node.js flags.";
		if (arg === "--" || arg === "-" || !arg.startsWith("-")) break;
		if (nodeSuppression.test(arg))
			return "Remove the Node.js warning suppression flag.";
		if (/^(?:-[ep]|--eval|--print)(?:=|$)/.test(arg)) inlineScript = true;
		if (nodeValueFlags.has(arg.replaceAll("_", "-"))) i++;
	}
}

// Ignore separate data arguments even when they are dynamic or look like flags.
const dataFlags = {
	actionlint: /^--?(?:config-file|format|pyflakes|stdin-filename)$/,
	pagefind:
		/^--(?:site|source|output-path|output-subdir|glob|root-selector|exclude-selectors|force-language|logfile)$/,
	wrangler:
		/^(?:-[ce]|--(?:config|cwd|env|name|port|ip|var|compatibility-date|persist-to|assets))$/,
	vite: /^(?:-[cm]|--(?:config|mode|base|host|port|outDir|out-dir|target|configLoader))$/,
	astro: /^--(?:root|config|tsconfig)$/,
};

export function commandIssue(argv) {
	if (!argv.length) return;
	const command = basename(argv[0]);
	let args = argv.slice(1);
	if (["env", "cross-env", "command", "exec"].includes(command)) {
		while (args[0]?.startsWith("-") || /^\w+=/.test(args[0])) {
			const issue = assignmentIssue(args.shift());
			if (issue) return issue;
		}
		return args.length ? commandIssue(args) : undefined;
	}
	if (["pnpm", "npx", "npm"].includes(command)) {
		// Project commands can prefix exec with pnpm's dependency check.
		while (args[0]?.startsWith("-")) {
			const option = args.shift();
			if (["--dir", "-C", "--filter", "-F"].includes(option)) args.shift();
			if (/^--config\.node-options(?:=|$)/.test(option)) {
				const issue = environmentIssue(
					"PNPM_CONFIG_NODE_OPTIONS",
					option.includes("=")
						? option.slice(option.indexOf("=") + 1)
						: args.shift(),
				);
				if (issue) return issue;
			}
		}
		// pnpm appends user arguments to the last command of these two scripts.
		// Their targets are pinned in check-suppression-config.test.mjs.
		if (command === "pnpm") {
			const [script, ...forwarded] = args[0] === "run" ? args.slice(1) : args;
			if (script === "build") return commandIssue(["pagefind", ...forwarded]);
			if (script === "check")
				return commandIssue(["astro", "check", ...forwarded]);
		}
		if (args[0] === "exec") args.shift();
		if (args[0] === "--") args.shift();
		return args.length ? commandIssue(args) : undefined;
	}
	if (command === "node") {
		if (args[0] === "scripts/ci/run-checked-tool.mjs")
			return commandIssue(args.slice(1));
		return nodeIssue(args);
	}
	if (!Object.hasOwn(dataFlags, command)) return;
	const end = args.indexOf("--");
	if (end >= 0) args = args.slice(0, end);
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (dynamicFlag(arg) && (command !== "astro" || args[0] === "check"))
			return `Use statically verifiable ${command} flags.`;
		if (dataFlags[command].test(arg) && args[i + 1]?.startsWith(unknownWord)) {
			i++;
			continue;
		}
		const [flag] = arg.split("=", 1);
		const value = arg.includes("=") ? arg.slice(flag.length + 1) : args[i + 1];
		const dynamic = value?.includes(unknownWord);
		if (command === "actionlint") {
			if (/^--?ignore$/.test(flag))
				return "Remove actionlint -ignore and fix the workflow.";
			if (/^--?shellcheck$/.test(flag)) {
				if (value === "")
					return "Do not disable ShellCheck with actionlint -shellcheck=.";
				if (dynamic && !value.replaceAll(unknownWord, ""))
					return "Provide a verifiable, nonempty ShellCheck path for actionlint -shellcheck.";
				if (arg === flag) i++;
			}
		}
		if (command === "pagefind" && flag === "--silent")
			return "Use pagefind --quiet to keep indexing warnings visible.";
		if (
			command === "wrangler" &&
			flag === "--log-level" &&
			(dynamic || ["error", "none"].includes(value))
		)
			return "Use wrangler --log-level warn or a more verbose level.";
		if (
			command === "vite" &&
			["--logLevel", "--log-level", "-l"].includes(flag) &&
			(dynamic || ["error", "silent"].includes(value))
		)
			return "Use Vite logLevel info or warn.";
		if (command === "astro" && flag === "--silent")
			return "Remove Astro --silent to keep warnings visible.";
		if (
			command === "astro" &&
			args[0] === "check" &&
			["--minimumSeverity", "--minimumFailingSeverity"].includes(flag) &&
			(dynamic || value === "error")
		)
			return "Keep Astro warnings visible during astro check.";
	}
}
