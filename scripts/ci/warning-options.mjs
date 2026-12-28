import { parse, RedirOperator, walk } from "sh-syntax/sync";
import {
	assignmentIssue,
	commandIssue,
	environmentIssue,
	unknownWord,
} from "./warning-policy.mjs";

export {
	commandIssue,
	environmentIssue,
	unknownWord,
	warningEnvironmentKeys,
} from "./warning-policy.mjs";

// Raw configuration can reference runtime values. Shell words instead retain
// the distinction between a substitution and a quoted literal dollar sign.
export function settingIssue(key, value) {
	return environmentIssue(key, /[$`]/.test(value) ? unknownWord : value);
}

const githubEnv = `${unknownWord}GITHUB_ENV`;
const writes = new Set([
	RedirOperator.RdrOut,
	RedirOperator.AppOut,
	RedirOperator.RdrAll,
	RedirOperator.AppAll,
]);

// Check the lines written, not every printf argument as a separate setting.
function* environmentLines([command, ...args]) {
	if (command === "echo") {
		const options = /^-[neE]+$/.test(args[0]) ? args.shift() : "";
		const text = args.join(" ");
		yield* (options.includes("e") ? text.replaceAll("\\n", "\n") : text).split(
			"\n",
		);
	}
	if (command !== "printf" || !args.length) return;
	if (args[0] === "--") args.shift();
	const format = args.shift()?.replaceAll("\\n", "\n");
	if (!format) return;
	let cursor = 0;
	do {
		const start = cursor;
		const text = format.replace(/%[-+ #0-9.]*[%a-zA-Z]/g, (token) => {
			if (token === "%%") return "%";
			const value = args[cursor++] ?? "";
			if (token === "%s") return value;
			if (token === "%b") return value.replaceAll("\\n", "\n");
			if (/^%[diu]$/.test(token) && /^\d+$/.test(value))
				return String(Number(value));
			return unknownWord;
		});
		yield* text.split("\n");
		if (cursor === start) break;
	} while (cursor < args.length);
}

const isolated = new Set(["CmdSubst", "ProcSubst", "Subshell", "FuncDecl"]);
const conditional = new Set([
	"IfClause",
	"ForClause",
	"WhileClause",
	"CaseClause",
	"CaseItem",
	"BinaryCmd",
]);

// Only propagate direct assignments within this script. Unsupported expansions
// stay unknown; no command, substitution or arithmetic is evaluated.
export function checkCommands(script, report, resolve = (text) => text) {
	let vars = new Map([["GITHUB_ENV", [githubEnv]]]);
	const scopes = new Map();
	const outputs = [];

	function expand(node, mode = "argument") {
		if (node.type === "Lit") {
			const escapes = mode === "quoted" ? /\\([$"`\\])/g : /\\(.)/g;
			const literal = node.value.replace(escapes, "$1");
			const value = resolve(literal);
			return mode === "argument" && value !== literal ? split(value) : [value];
		}
		if (node.type === "SglQuoted") return [resolve(node.value)];
		if (node.type === "ParamExp") {
			const values = vars.get(node.param?.value);
			if (
				!values ||
				node.exp ||
				node.repl ||
				node.slice ||
				node.length ||
				node.excl
			)
				return [unknownWord];
			const index = node.index ? word(node.index) : "0";
			if (index === "@" || index === "*") {
				if (mode === "argument") return values.flatMap(split);
				return index === "@" ? values : [values.join(" ")];
			}
			if (!/^\d+$/.test(index)) return [unknownWord];
			const value = values[index] ?? unknownWord;
			return mode === "argument" ? split(value) : [value];
		}
		if (node.type !== "Word" && node.type !== "DblQuoted") return [unknownWord];
		const result = [];
		for (const part of node.parts) {
			const fields = expand(part, node.type === "DblQuoted" ? "quoted" : mode);
			if (!fields.length) continue;
			if (result.length) result[result.length - 1] += fields[0];
			else result.push(fields[0]);
			for (let i = 1; i < fields.length; i++) result.push(fields[i]);
			// Bound repeated self-concatenation, including array expansions.
			if (result.length > 1024 || result.at(-1).length > 32768)
				return [unknownWord];
		}
		if (!node.parts.length) return [""];
		return result;
	}

	function split(value) {
		return value.split(/[ \t\n]+/).filter(Boolean);
	}

	function word(node) {
		return node ? expand(node, "assignment").join(" ") : "";
	}

	function assign(node) {
		if (!node.name) {
			// Quoting an entire export assignment leaves it as an ordinary word.
			const match = /^([A-Za-z_]\w*)=(.*)$/s.exec(word(node.value));
			if (!match) return;
			vars.set(match[1], [match[2]]);
			return environmentIssue(match[1], match[2]);
		}
		if (node.naked) return;
		const key = node.name.value;
		const previous = vars.get(key) ?? [];
		let values;
		if (node.array) {
			values = node.array.elems.flatMap((elem) =>
				elem.value ? expand(elem.value) : [unknownWord],
			);
			if (node.append) values = previous.concat(values);
		} else if (node.index) {
			const index = word(node.index);
			values = previous.slice();
			if (/^(?:0|[1-9]\d*)$/.test(index) && Number(index) <= previous.length)
				values[index] =
					(node.append ? (previous[index] ?? "") : "") + word(node.value);
			else values = [unknownWord];
		} else {
			const prefix = node.append ? (previous[0] ?? unknownWord) : "";
			values = [prefix + word(node.value)];
		}
		if (values.length > 1024 || values.join(" ").length > 32768)
			values = [unknownWord];
		vars.set(key, values);
		return environmentIssue(key, values.join(" "));
	}

	walk(parse(script), {
		enter(node, parent) {
			if (node.type === "Stmt") {
				const redirect = node.redirs.findLast(
					(r) => writes.has(r.op) && (!r.n || r.n.value === "1"),
				);
				const inherited = parent?.type !== "CmdSubst" && outputs.at(-1);
				outputs.push(redirect ? word(redirect.word) === githubEnv : inherited);
			}
			const temporary =
				node.type === "CallExpr" && node.args.length && node.assigns.length;
			// A value assigned in the then branch cannot be used in the else branch.
			if (node.type === "IfClause" && parent?.type === "IfClause") {
				const before = scopes.get(parent);
				for (const [key, value] of vars)
					if (value !== before.get(key)) vars.delete(key);
			}
			if (temporary || isolated.has(node.type) || conditional.has(node.type)) {
				scopes.set(node, vars);
				vars = new Map(vars);
			}
			if (node.type !== "CallExpr" || !node.args.length) return;
			const argv = node.args.flatMap((arg) => expand(arg));
			const message = commandIssue(argv);
			if (message) report(node.start, message);
			if (outputs.at(-1)) {
				for (const line of environmentLines(argv)) {
					const issue = assignmentIssue(line);
					if (issue) report(node.start, issue);
				}
			}
		},
		exit(node) {
			if (node.type === "Stmt") outputs.pop();
			if (node.type === "Assign") {
				const issue = assign(node);
				if (issue) report(node.start, issue);
			}
			const outer = scopes.get(node);
			if (!outer) return;
			// A branch or loop might not run. Its writes cannot prove a later
			// value safe. Local command prefixes and subshells never escape.
			if (conditional.has(node.type)) {
				for (const [key, value] of outer)
					if (value !== vars.get(key)) outer.delete(key);
			}
			vars = outer;
			scopes.delete(node);
		},
	});
}
