import { basename } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { BinCmdOperator, parse, RedirOperator, walk } from "sh-syntax/sync";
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

// Unsupported substitutions and arithmetic stay unknown.
function shellWords({ vars, args }, resolve) {
	function expand(node, mode = "argument") {
		if (node.type === "Lit") {
			const escapes = mode === "quoted" ? /\\([$"`\\])/g : /\\(.)/g;
			const literal = node.value.replace(escapes, "$1");
			const value = resolve(literal);
			return mode === "argument" && value !== literal ? split(value) : [value];
		}
		if (node.type === "SglQuoted") return [resolve(node.value)];
		if (node.type === "ParamExp") {
			const name = node.param?.value;
			const positional = name === "@" || name === "*";
			const values = positional
				? args
				: /^[1-9]\d*$/.test(name)
					? [args?.[Number(name) - 1] ?? unknownWord]
					: vars.get(name);
			if (
				!values ||
				node.exp ||
				node.repl ||
				node.slice ||
				node.length ||
				node.excl
			)
				return [unknownWord];
			const index = positional ? name : node.index ? word(node.index) : "0";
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

	function assign(node, locals) {
		if (!node.name) {
			// Quoting an entire export assignment leaves it as an ordinary word.
			const match = /^([A-Za-z_]\w*)=(.*)$/s.exec(word(node.value));
			if (!match) return;
			locals?.add(match[1]);
			vars.set(match[1], [match[2]]);
			return environmentIssue(match[1], match[2]);
		}
		locals?.add(node.name.value);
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

	return { assign, expand, word };
}

// Keep offsets in sh-syntax's UTF-8 byte units, including inside nested scripts.
export function embeddedScript(command, argv, sources, stdin) {
	const node = command === "node";
	if (!node && command !== "bash" && command !== "sh") return;
	for (let i = 1; i < argv.length; i++) {
		const option = argv[i];
		if (option === "-" || (!node && option === "-s")) return stdin;
		if (!option.startsWith("-") || option === "--") return;
		if (
			node &&
			/^(?:-r|-C|--(?:require|import|input-type|loader|conditions))$/.test(
				option,
			)
		) {
			i++;
			continue;
		}
		if (
			node
				? !/^(?:-e|--eval)(?:=|$)/.test(option)
				: !/^-[a-zA-Z]*c[a-zA-Z]*$/.test(option)
		)
			continue;
		const prefix = option.indexOf("=") + 1;
		const index = prefix ? i : i + 1;
		if (argv[index] === undefined) return;
		const source = sources?.[index];
		const start = (source?.start ?? 0) + prefix;
		const quoted = source?.parts.some(
			(part) =>
				(part.start === start || part.start === source.start) &&
				(part.type === "SglQuoted" || part.type === "DblQuoted"),
		);
		return {
			code: argv[index].slice(prefix),
			start: start + (quoted ? 1 : 0),
			args: node ? undefined : argv.slice(index + 2),
		};
	}
	return stdin;
}

// A path keeps the entire set of bindings together. Merging each variable
// independently would pair a command from one branch with another's flags.
const maxPaths = 64;
const maxDepth = 32;
const maxIterations = 64;
const maxCalls = 8;
const maxVisits = 16384;

export function checkCommands(
	script,
	report,
	resolve = (text) => text,
	{ onNodeScript, checkWrite, args: initialArgs } = {},
) {
	const reported = new Set();
	const embedded = new Set();
	let visits = 0;
	const limit = new Error(
		"Simplify shell control flow so warning settings can be verified.",
	);

	function analyze(source, offset, stdout, depth, args) {
		const declarations = [];
		const called = new Set();
		let calls = 0;
		function issue(start, message) {
			if (!message) return;
			const key = `${offset + start}:${message}`;
			if (reported.has(key)) return;
			reported.add(key);
			report(offset + start, message);
		}
		function stop(start) {
			issue(start, limit.message);
			throw limit;
		}
		function unique(paths, start) {
			const result = [];
			for (const path of paths) {
				if (result.some((other) => isDeepStrictEqual(other, path))) continue;
				if (result.length === maxPaths) stop(start);
				result.push(path);
			}
			return result;
		}

		function statements(stmts, incoming, output, nesting) {
			let paths = incoming;
			for (const stmt of stmts) {
				const next = paths.flatMap((state) =>
					statement(stmt, state, output, nesting),
				);
				if (!stmt.background) paths = unique(next, stmt.start);
			}
			return paths;
		}

		function loopPaths(cmd, expand, visit) {
			const name = cmd.loop?.name?.value;
			const values = cmd.loop?.items?.flatMap((item) => expand(item));
			if (values?.length > maxIterations) stop(cmd.start);
			function iteration(paths, value) {
				if (!name) return visit(cmd.do, paths);
				issue(cmd.loop.start, environmentIssue(name, value));
				return visit(
					cmd.do,
					paths.map((path) => ({
						...path,
						vars: new Map(path.vars).set(name, [value]),
					})),
				);
			}
			const condition = cmd.cond ?? [];
			let paths = visit(condition);
			for (const value of values?.length ? values : [unknownWord]) {
				if (value !== unknownWord) {
					paths = iteration(paths, value);
					continue;
				}
				// A runtime list or condition can yield zero or more iterations.
				// Revisit only new bindings. unique caps the number of paths.
				let seen = 0;
				while (seen < paths.length) {
					const after = iteration(paths.slice(seen), value);
					seen = paths.length;
					paths = unique([...paths, ...visit(condition, after)], cmd.start);
				}
			}
			return paths;
		}

		function statement(stmt, state, output, nesting) {
			if (++visits > maxVisits || nesting > maxDepth) stop(stmt.start);
			const { cmd, redirs } = stmt;
			const { word, expand } = shellWords(state, resolve);
			const redirect = redirs.findLast(
				(r) => writes.has(r.op) && (!r.n || r.n.value === "1"),
			);
			const destination = redirect && word(redirect.word);
			const toEnv = redirect ? destination === githubEnv : output;
			const visit = (stmts, paths = [state], out = toEnv) =>
				statements(stmts, paths, out, nesting + 1);

			// Inspect substitutions in arguments, assignments and redirects. Their
			// stdout and assignments do not reach the enclosing command.
			walk([cmd, redirs], (node) => {
				if (node.type === "Stmt") return false;
				if (node.type === "CmdSubst" || node.type === "ProcSubst") {
					visit(node.stmts, [state], false);
					return false;
				}
			});
			switch (cmd?.type) {
				case "Block":
					return visit(cmd.stmts);
				case "Subshell":
					visit(cmd.stmts);
					return [state];
				case "TimeClause":
				case "CoprocClause":
					return cmd.stmt ? visit([cmd.stmt]) : [state];
				case "BinaryCmd": {
					if (
						cmd.op === BinCmdOperator.Pipe ||
						cmd.op === BinCmdOperator.PipeAll
					) {
						visit([cmd.x], [state], false);
						visit([cmd.y]);
						return [state];
					}
					const left = visit([cmd.x]);
					return [...left, ...visit([cmd.y], left)];
				}
				case "IfClause": {
					let remaining = [state];
					const paths = [];
					for (let branch = cmd; branch; branch = branch.else) {
						remaining = visit(branch.cond, remaining);
						paths.push(...visit(branch.then, remaining));
						if (!branch.cond.length) return paths;
					}
					return [...paths, ...remaining];
				}
				case "CaseClause": {
					const paths = cmd.items.flatMap((item) => visit(item.stmts));
					const exhaustive = cmd.items.some((item) =>
						item.patterns.some(
							(p) =>
								p.parts.length === 1 &&
								p.parts[0].type === "Lit" &&
								p.parts[0].value === "*",
						),
					);
					return exhaustive ? paths : [...paths, state];
				}
				case "ForClause":
				case "WhileClause":
					return loopPaths(cmd, expand, visit);
				case "FuncDecl": {
					const functions = new Map(state.functions).set(
						cmd.name.value,
						cmd.body,
					);
					const declared = { ...state, functions };
					declarations.push({ body: cmd.body, declared });
					return [declared];
				}
				case "DeclClause":
				case "CallExpr":
					break;
				default:
					return [state];
			}
			const declaration = cmd.type === "DeclClause";
			const assignments = declaration ? cmd.args : cmd.assigns;
			const next = { ...state, vars: new Map(state.vars) };
			const { assign } = shellWords(next, resolve);
			const local = cmd.variant?.value === "local";
			if (local) next.locals = new Set(state.locals);
			for (const assignment of assignments) {
				issue(
					assignment.start,
					assign(assignment, local ? next.locals : undefined),
				);
			}
			if (declaration || !cmd.args.length) return [next];

			const sources = [];
			const argv = cmd.args.flatMap((arg) => {
				const fields = expand(arg);
				for (const _ of fields) sources.push(arg);
				return fields;
			});
			const body = state.functions.get(argv[0]);
			if (body) {
				if (++calls > maxCalls) stop(cmd.start);
				called.add(body);
				next.args = argv.slice(1);
				next.locals = new Set(assignments.map((item) => item.name.value));
				const result = visit([body], [next]);
				calls--;
				return result.map((path) => {
					const vars = new Map(path.vars);
					for (const name of path.locals) {
						if (state.vars.has(name)) vars.set(name, state.vars.get(name));
						else vars.delete(name);
					}
					return { ...state, vars, functions: path.functions };
				});
			}

			issue(cmd.start, commandIssue(argv));
			if (toEnv) {
				for (const line of environmentLines(argv))
					issue(cmd.start, assignmentIssue(line));
			} else if (
				destination &&
				checkWrite &&
				["echo", "printf"].includes(argv[0])
			) {
				issue(
					cmd.start,
					checkWrite(destination, [...environmentLines(argv)].join("\n")),
				);
			}
			inspectScript(argv, sources, redirs, word, toEnv, nesting, destination);
			return [state];
		}

		function inspectScript(
			fields,
			sources,
			redirs,
			word,
			toEnv,
			nesting,
			destination,
		) {
			// Keep the word positions aligned when stepping over launchers.
			let index = 0;
			while (
				["env", "cross-env", "exec", "command"].includes(
					basename(fields[index] ?? ""),
				)
			) {
				index++;
				while (/^\w+=/.test(fields[index])) index++;
				if (fields[index] === "--") index++;
			}
			if (fields[index] === "pnpm" && fields[index + 1] === "exec") index += 2;
			const argv = index ? fields.slice(index) : fields;
			const command = basename(argv[0] ?? "");
			if (!["node", "bash", "sh", "cat"].includes(command)) return;
			const input = redirs.findLast(
				(r) =>
					(r.hdoc || r.op === RedirOperator.RdrIn) &&
					(!r.n || r.n.value === "0"),
			);
			let stdin;
			if (input?.hdoc) {
				const code = input.hdoc.parts
					.map((part) =>
						part.type === "Lit" ? resolve(part.value) : word(part),
					)
					.join("");
				stdin = { code, start: input.hdoc.start };
				if (command === "cat" && destination && !toEnv && argv.length === 1)
					issue(stdin.start, checkWrite?.(destination, code));
				if (
					command === "cat" &&
					toEnv &&
					(argv.length === 1 || argv.includes("-"))
				) {
					let start = stdin.start;
					const bytes = Buffer.from(source);
					for (const line of code.split("\n")) {
						const value =
							input.op === RedirOperator.DashHdoc
								? line.replace(/^\t+/, "")
								: line;
						issue(start, assignmentIssue(value));
						// Use original bytes: expansions can change the line length.
						const newline = bytes.indexOf(10, start);
						if (newline >= 0) start = newline + 1;
					}
				}
			}
			const nested = embeddedScript(command, argv, sources.slice(index), stdin);
			if (nested && !nested.code.includes(unknownWord)) {
				const start = offset + nested.start;
				if (command === "node") {
					const key = `${start}:${nested.code}`;
					if (!embedded.has(key)) onNodeScript?.(nested.code, start);
					embedded.add(key);
				} else {
					analyze(nested.code, start, toEnv, nesting + 1, nested.args);
				}
			}
		}

		const initial = {
			vars: new Map([["GITHUB_ENV", [githubEnv]]]),
			functions: new Map(),
			args,
		};
		statements(parse(source).stmts, [initial], stdout, depth);
		// An unused helper may contain a direct suppression. Called helpers
		// were already checked with their actual arguments and caller's bindings.
		for (const { body, declared } of declarations) {
			if (!called.has(body)) statements([body], [declared], false, depth + 1);
		}
	}
	try {
		analyze(script, 0, false, 0, initialArgs);
	} catch (error) {
		if (error !== limit) throw error;
	}
}
