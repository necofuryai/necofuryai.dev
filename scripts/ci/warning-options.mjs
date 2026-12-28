import { basename } from "node:path";
import { parse, walk } from "sh-syntax/sync";

// Preserve static parts of quoted words such as "$RUNNER_TEMP/actionlint".
// A substitution is neither a known value nor an empty argument.
function word(node) {
	if (node.type === "Lit") return node.value.replace(/\\(.)/g, "$1");
	if (node.type === "SglQuoted") return node.value;
	if (node.type === "Word" || node.type === "DblQuoted")
		return node.parts.map(word).join("");
	if (node.type === "ParamExp") return `$${node.param?.value}`;
	return "$unknown";
}

const nodeSuppression =
	/^--(?:no[-_]warnings|no[-_]deprecation|disable[-_]warning)(?:=|$)/;

export function environmentIssue(key, value) {
	const text = String(value).trim();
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

function assignmentIssue(text) {
	const equals = text.indexOf("=");
	if (equals > 0)
		return environmentIssue(text.slice(0, equals), text.slice(equals + 1));
}

// A separate flag value (e.g. --test-concurrency 2) isn't the script name.
const nodeValueFlags = new Set([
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

// Stop at the entry point. Arguments following it belong to the script.
function nodeIssue(args) {
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === "--" || arg === "-" || !arg.startsWith("-")) break;
		if (nodeSuppression.test(arg))
			return "Remove the Node.js warning suppression flag.";
		if (nodeValueFlags.has(arg.replaceAll("_", "-"))) i++;
	}
}

function commandIssue(argv) {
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
			if (/^--config\.node-options=/.test(option)) {
				const issue = environmentIssue(
					"PNPM_CONFIG_NODE_OPTIONS",
					option.slice(option.indexOf("=") + 1),
				);
				if (issue) return issue;
			}
		}
		if (args[0] === "exec") args.shift();
		if (args[0] === "--") args.shift();
		return args.length ? commandIssue(args) : undefined;
	}
	if (command === "node") return nodeIssue(args);
	const end = args.indexOf("--");
	if (end >= 0) args = args.slice(0, end);
	for (const [i, arg] of args.entries()) {
		const [flag, inline] = arg.split("=", 2);
		const value = inline ?? args[i + 1];
		if (command === "actionlint") {
			if (/^--?ignore$/.test(flag))
				return "Remove actionlint -ignore and fix the workflow.";
			if (/^--?shellcheck$/.test(flag) && value === "")
				return "Do not disable ShellCheck with actionlint -shellcheck=.";
		}
		if (command === "pagefind" && flag === "--silent")
			return "Use pagefind --quiet to keep indexing warnings visible.";
		if (
			command === "wrangler" &&
			flag === "--log-level" &&
			["error", "none"].includes(value)
		)
			return "Use wrangler --log-level warn or a more verbose level.";
		if (
			command === "vite" &&
			["--logLevel", "--log-level", "-l"].includes(flag) &&
			["error", "silent"].includes(value)
		)
			return "Use Vite logLevel info or warn.";
		if (
			command === "astro" &&
			args[0] === "check" &&
			flag === "--minimumSeverity" &&
			value === "error"
		)
			return "Keep Astro warnings visible during astro check.";
	}
}

export function checkCommands(script, report) {
	walk(parse(script), (node, parent) => {
		if (node.type === "Assign" && node.name && node.value) {
			const message = environmentIssue(node.name.value, word(node.value));
			if (message) report(node.start, message);
		}
		if (node.type !== "CallExpr" || !node.args.length) return;
		const argv = node.args.map(word);
		const message = commandIssue(argv);
		if (message) report(node.start, message);

		// Writing to GITHUB_ENV configures later steps. Plain output is data.
		if (
			["echo", "printf"].includes(argv[0]) &&
			parent?.redirs?.some((redirect) => word(redirect.word) === "$GITHUB_ENV")
		) {
			for (const arg of argv.slice(1)) {
				const issue = assignmentIssue(arg);
				if (issue) report(node.start, issue);
			}
		}
	});
}
