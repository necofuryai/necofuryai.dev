import { basename, posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { BinCmdOperator, parse, RedirOperator, walk } from "sh-syntax/sync";
import { githubEnv, javascriptDataURL } from "./generated-node.mjs";
import { githubEnvIssues, readGithubEnv } from "./github-env.mjs";
import {
	commandIssue,
	environmentIssue,
	nodePreloads,
	nodeValueFlags,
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

// The shell parser discards NUL. Preserve the position of unresolved words
// with a single-byte placeholder that cannot collide with the source.
export function maskedShell(code) {
	if (!code.includes(unknownWord)) return { source: code };
	for (let i = 1; i < 32; i++) {
		const marker = String.fromCharCode(i);
		if (code.includes(marker) || /\s/.test(marker)) continue;
		return {
			source: code.replaceAll(unknownWord, marker),
			resolve: (text) => text.replaceAll(marker, unknownWord),
		};
	}
	throw new RangeError("Cannot represent unresolved shell words.");
}

const runnerTemp = `${unknownWord}RUNNER_TEMP`;
const writes = new Set([
	RedirOperator.RdrOut,
	RedirOperator.AppOut,
	RedirOperator.RdrAll,
	RedirOperator.AppAll,
	RedirOperator.RdrClob,
	RedirOperator.DplOut,
]);

const maxOutput = 32768;

function escapes(text) {
	return text.replace(
		/\\([\\nrt])/g,
		(_, char) => ({ "\\": "\\", n: "\n", r: "\r", t: "\t" })[char],
	);
}

// Preserve actual record boundaries: printf repeats its format and echo -n
// need not end a line. A subsequent >> may complete the same record.
function printed(command, args) {
	if (command === "echo") {
		let options = "";
		while (/^-[neE]+$/.test(args[0])) options += args.shift();
		const text = args.join(" ");
		const expanded =
			options.lastIndexOf("e") > options.lastIndexOf("E")
				? escapes(text)
				: text;
		return options.includes("n") ? expanded : `${expanded}\n`;
	}
	if (args[0] === "--") args.shift();
	const format = escapes(args.shift() ?? "");
	let cursor = 0;
	let output = "";
	do {
		const start = cursor;
		output += format.replace(/%[-+ #0-9.]*[%a-zA-Z]/g, (token) => {
			if (token === "%%") return "%";
			const value = args[cursor++] ?? "";
			if (token === "%s") return value;
			if (token === "%b") return escapes(value);
			if (/^%[diu]$/.test(token) && /^\d+$/.test(value))
				return String(Number(value));
			return unknownWord;
		});
		if (cursor === start || output.length > maxOutput) break;
	} while (cursor < args.length);
	return output;
}

// A generated file consists only of bytes from the current shell path.
// Ignore unrelated runtime destinations, even if they share a file name.
function fileKey(path) {
	if (!path || path === "/dev/null") return;
	if (path === githubEnv) return path;
	if (path.startsWith(`${runnerTemp}/`) && !path.slice(1).includes(unknownWord))
		return runnerTemp + posix.normalize(path.slice(runnerTemp.length));
	if (!path.includes(unknownWord)) return posix.normalize(path);
}

// Keep a bounded marker for large data files. Only a consumer that executes
// or checks the contents needs to fail when the text cannot be represented.
function tooLarge(start) {
	return { code: "", offsets: [start], tooLarge: true };
}

function append(previous, output) {
	if (previous?.tooLarge) return previous;
	if (output.tooLarge) return output;
	if (!previous?.code) return output;
	if (!output?.code) return previous;
	if (previous.code.length + output.code.length > maxOutput)
		return tooLarge(previous.offsets[0]);
	const newline = previous.code.endsWith("\n");
	return {
		code: previous.code + output.code,
		offsets: previous.offsets
			.slice(0, newline ? -1 : undefined)
			.concat(output.offsets.slice(newline ? 0 : 1)),
	};
}

function byteMapper({ code, offsets }) {
	const starts = [0];
	for (const line of code.split("\n"))
		starts.push(starts.at(-1) + Buffer.byteLength(line) + 1);
	return (byte) => {
		let line = 0;
		let high = offsets.length;
		while (line + 1 < high) {
			const middle = (line + high) >> 1;
			if (starts[middle] <= byte) line = middle;
			else high = middle;
		}
		return offsets[line] + (byte - starts[line]);
	};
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
		if (node.type === "SglQuoted")
			return [resolve(node.dollar ? escapes(node.value) : node.value)];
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

// Preserve argument indexes so diagnostics can refer to the original words.
function commandIndex(fields) {
	let i = 0;
	while (
		["env", "cross-env", "exec", "command"].includes(basename(fields[i] ?? ""))
	) {
		const launcher = basename(fields[i++]);
		if (launcher === "env") {
			while (
				["-i", "--ignore-environment", "-u", "--unset"].includes(fields[i])
			)
				i += fields[i] === "-u" || fields[i] === "--unset" ? 2 : 1;
		}
		while (/^\w+=/.test(fields[i])) i++;
		if (fields[i] === "--") i++;
	}
	if (fields[i] === "pnpm") {
		let next = i + 1;
		while (fields[next]?.startsWith("-")) {
			const option = fields[next++];
			if (["--dir", "-C", "--filter", "-F"].includes(option)) next++;
		}
		if (fields[next] === "exec") i = next + (fields[next + 1] === "--" ? 2 : 1);
	}
	return i;
}

// Stop at the entry point. An application's arguments can themselves look
// like scripts, options or paths without ever being executed.
function entry(command, argv) {
	const node = command === "node";
	if (!node && command !== "bash" && command !== "sh") return;
	let i = 1;
	for (; i < argv.length; i++) {
		const option = argv[i];
		if (option === "--") {
			i++;
			break;
		}
		if (option === "-") break;
		if (!option.startsWith("-")) break;
		if (
			node
				? option === "-c" || option === "--check"
				: /^-[a-zA-Z]*n[a-zA-Z]*$/.test(option)
		)
			return;
		if (
			node
				? /^(?:-e|-p|--eval|--print)(?:=|$)/.test(option)
				: /^-[a-zA-Z]*c[a-zA-Z]*$/.test(option)
		) {
			const prefix = option.indexOf("=") + 1;
			return { index: prefix ? i : i + 1, prefix };
		}
		if (!node && /^-[a-zA-Z]*s[a-zA-Z]*$/.test(option))
			return {
				stdin: true,
				args: argv.slice(i + (argv[i + 1] === "--" ? 2 : 1)),
			};
		if (
			node
				? nodeValueFlags.has(option.replaceAll("_", "-"))
				: /^[-+][oO]$/.test(option)
		)
			i++;
	}
	if (i === argv.length) return { stdin: true };
	if (argv[i] === "-" || argv[i] === "/dev/stdin")
		return { stdin: true, args: argv.slice(i + 1) };
	return { path: argv[i], args: argv.slice(i + 1) };
}

export function scriptTarget(fields) {
	const argv = fields.slice(commandIndex(fields));
	const command = basename(argv[0] ?? "");
	if ((command === "source" || argv[0] === ".") && argv[1])
		return { command: "sh", path: argv[1], args: argv.slice(2) };
	if (argv[0]?.includes("/") && /\.(?:[cm]?js|(?:ba)?sh)$/.test(command)) {
		return {
			command:
				command.endsWith(".sh") || command.endsWith(".bash") ? "sh" : "node",
			path: argv[0],
			args: argv.slice(1),
		};
	}
	const program = entry(command, argv);
	if (program?.path) return { command, path: program.path, args: program.args };
}

// Keep offsets in sh-syntax's UTF-8 byte units, including inside nested scripts.
export function embeddedScript(command, argv, sources, stdin) {
	const program = entry(command, argv);
	if (!program || program.path) return;
	if (program.stdin) return stdin && { ...stdin, args: program.args };
	const { index, prefix } = program;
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
		args: command === "node" ? undefined : argv.slice(index + 2),
	};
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
	{ onNodeScript, checkWrite, onLaunch, args: initialArgs } = {},
) {
	const reported = new Set();
	const embedded = new Set();
	let visits = 0;
	const limit = new Error(
		"Simplify shell control flow so warning settings can be verified.",
	);

	function diagnostic(start, message) {
		if (!message) return;
		const key = `${start}:${message}`;
		if (reported.has(key)) return;
		reported.add(key);
		report(start, message);
	}

	function finish(paths) {
		for (const { files } of paths) {
			const pending = files.get(githubEnv);
			if (!pending) continue;
			for (const { line, message } of githubEnvIssues(pending.code))
				diagnostic(pending.offsets[line - 1], message);
		}
	}

	function checkSize(data) {
		if (!data?.tooLarge) return;
		diagnostic(data.offsets[0], limit.message);
		throw limit;
	}

	function nodeScript(data) {
		checkSize(data);
		if (!onNodeScript || !data?.code || data.code.trim() === unknownWord)
			return;
		const key = `${data.offsets}:${data.code}`;
		if (embedded.has(key)) return;
		embedded.add(key);
		const locate = byteMapper(data);
		onNodeScript(data.code, locate(0), locate);
	}

	function analyze(
		source,
		origin,
		stdout,
		depth,
		args,
		{ files, stdin },
		resolveWord,
	) {
		const bytes = Buffer.from(source);
		const declarations = [];
		const called = new Set();
		let calls = 0;
		function issue(start, message) {
			diagnostic(origin(start), message);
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
				if (stmt.background) finish(next);
				else paths = unique(next, stmt.start);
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

		function generated(code, start, end, heredoc = false) {
			if (code.length > maxOutput) return tooLarge(origin(start));
			const offsets = [];
			let position = start;
			for (const line of code.split("\n")) {
				// Expansions and printf escapes can change byte lengths. Prefer
				// literal positions, falling back to the producing word or line.
				const newline = heredoc ? bytes.indexOf(10, position) : -1;
				const found = bytes
					.subarray(position, newline < 0 ? end : newline)
					.indexOf(line);
				offsets.push(origin(found < 0 ? position : position + found));
				if (heredoc) {
					if (newline >= 0 && newline < end) position = newline + 1;
				} else if (found >= 0) position += found + Buffer.byteLength(line);
			}
			return { code, offsets };
		}

		function readInput(input, word, state) {
			if (input.hdoc) {
				const code = input.hdoc.parts
					.map((part) =>
						part.type === "Lit" ? resolveWord(part.value) : word(part),
					)
					.join("");
				return generated(
					input.op === RedirOperator.DashHdoc
						? code.replace(/^\t+/gm, "")
						: code,
					input.hdoc.start,
					input.hdoc.end,
					true,
				);
			}
			if (input.op === RedirOperator.WordHdoc)
				return generated(
					`${word(input.word)}\n`,
					input.word.start,
					input.word.end,
				);
			return state.files.get(fileKey(word(input.word)));
		}

		function write(state, key, data, start) {
			if (!key || !data) return state;
			let content = append(state.files.get(key), data);
			if (key === githubEnv) {
				checkSize(content);
				// Drop complete records so harmless writes in a loop converge.
				const { issues, consumed } = readGithubEnv(content.code, true);
				for (const { line, message } of issues)
					diagnostic(content.offsets[line - 1], message);
				if (consumed) {
					content = {
						code: content.code.split("\n").slice(consumed).join("\n"),
						offsets: content.offsets.slice(consumed),
					};
					if (!content.code) return redirectTo(state, key, false);
				}
			}
			if (state.files.size >= maxPaths && !state.files.has(key)) stop(start);
			return { ...state, files: new Map(state.files).set(key, content) };
		}

		function checkFile(key, state) {
			if (key === githubEnv || !checkWrite) return;
			const content = state.files.get(key);
			if (!content) return;
			const { code, offsets } = content;
			diagnostic(offsets[0], checkWrite(key, code, content.tooLarge));
		}

		function redirectTo(state, key, appending) {
			if (appending || !state.files.has(key)) return state;
			const files = new Map(state.files);
			files.delete(key);
			return { ...state, files };
		}

		function statement(stmt, state, output, nesting) {
			if (++visits > maxVisits || nesting > maxDepth) stop(stmt.start);
			const { word, expand } = shellWords(state, resolveWord);
			const redirect = stmt.redirs.findLast(
				(r) =>
					writes.has(r.op) &&
					(!r.n || r.n.value === "1") &&
					(r.op !== RedirOperator.DplOut || word(r.word) !== "1"),
			);
			const input = stmt.redirs.findLast(
				(r) =>
					(r.hdoc ||
						r.op === RedirOperator.RdrIn ||
						r.op === RedirOperator.WordHdoc) &&
					(!r.n || r.n.value === "0"),
			);
			const destination = redirect && word(redirect.word);
			const target =
				redirect?.op === RedirOperator.DplOut && /^(?:\d+|-)$/.test(destination)
					? undefined
					: redirect
						? fileKey(destination)
						: output;
			const next = redirect
				? redirectTo(
						state,
						target,
						[RedirOperator.AppOut, RedirOperator.AppAll].includes(redirect.op),
					)
				: state;
			const redirected = input
				? { ...next, stdin: readInput(input, word, state) }
				: next;
			const paths = execute(stmt, redirected, target, nesting, expand);
			if (redirect && target) {
				for (const path of paths) checkFile(target, path);
			}
			return input
				? paths.map((path) => ({ ...path, stdin: state.stdin }))
				: paths;
		}

		function execute({ cmd, redirs }, state, target, nesting, expand) {
			const visit = (stmts, paths = [state], out = target) =>
				statements(stmts, paths, out, nesting + 1);
			const keepStreams = ({ files, stdin }) => ({ ...state, files, stdin });
			const consumed = state.stdin ? { ...state, stdin: undefined } : state;

			// Inspect substitutions in arguments, assignments and redirects. Their
			// stdout and assignments do not reach the enclosing command.
			walk([cmd, redirs], (node) => {
				if (node.type === "Stmt") return false;
				if (node.type === "CmdSubst" || node.type === "ProcSubst") {
					finish(visit(node.stmts, [consumed], false));
					return false;
				}
			});
			switch (cmd?.type) {
				case "Block":
					return visit(cmd.stmts);
				case "Subshell":
					return visit(cmd.stmts).map(keepStreams);
				case "TimeClause":
				case "CoprocClause":
					return cmd.stmt ? visit([cmd.stmt]) : [state];
				case "BinaryCmd": {
					if (
						cmd.op === BinCmdOperator.Pipe ||
						cmd.op === BinCmdOperator.PipeAll
					) {
						// Each side of the pipe runs in a subshell. Only generated
						// bytes and file writes survive, never the shell bindings.
						const pipe = Symbol();
						return visit([cmd.x], [state], pipe).flatMap((left) => {
							const right = redirectTo(keepStreams(left), pipe, false);
							const input = { ...right, stdin: left.files.get(pipe) };
							return visit([cmd.y], [input]).map(({ files }) => ({
								...state,
								files,
								stdin: left.stdin,
							}));
						});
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
			const { assign } = shellWords(next, resolveWord);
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
					return {
						...state,
						vars,
						functions: path.functions,
						files: path.files,
						stdin: path.stdin,
					};
				});
			}

			issue(cmd.start, commandIssue(argv));
			onLaunch?.(argv, origin(cmd.start));
			const index = commandIndex(argv);
			const command = basename(argv[index] ?? "");
			const args = argv.slice(index + 1);

			if (command === "node") {
				for (const path of nodePreloads(args)) {
					const code = javascriptDataURL(path);
					if (code !== undefined) {
						nodeScript(generated(code, cmd.start, cmd.end));
					} else {
						onLaunch?.(["node", path], origin(cmd.start));
						nodeScript(
							state.files.get(fileKey(path.replace(/^file:\/\//, ""))),
						);
					}
				}
			}

			if (command === "tee") {
				let appending = false;
				let next = consumed;
				while (args[0]?.startsWith("-")) {
					const flag = args.shift();
					if (flag === "--") break;
					if (flag === "--append" || /^-[ai]*a[ai]*$/.test(flag))
						appending = true;
				}
				for (const path of args) {
					const key = fileKey(path);
					if (!key) continue;
					next = write(
						redirectTo(next, key, appending),
						key,
						state.stdin,
						cmd.start,
					);
					checkFile(key, next);
				}
				return [write(next, target, state.stdin, cmd.start)];
			}
			if (target && (command === "echo" || command === "printf")) {
				const data = generated(printed(command, args), cmd.start, cmd.end);
				return [write(state, target, data, cmd.start)];
			}
			if (command === "cat") {
				let next = state;
				if (args[0] === "--") args.shift();
				for (const file of args.length ? args : ["-"]) {
					const reads = file === "-" || file === "/dev/stdin";
					const data = reads ? next.stdin : state.files.get(fileKey(file));
					next = write(
						reads ? { ...next, stdin: undefined } : next,
						target,
						data,
						cmd.start,
					);
				}
				return [next];
			}

			const program = scriptTarget(argv);
			const nested = program
				? state.files.get(fileKey(program.path))
				: embeddedScript(
						command,
						argv.slice(index),
						sources.slice(index),
						state.stdin,
					);
			checkSize(nested);
			const after = !program && nested?.offsets ? consumed : state;
			if (!nested?.code || nested.code.trim() === unknownWord) return [after];
			const data = nested.offsets
				? nested
				: generated(nested.code, nested.start, cmd.end);
			if ((program?.command ?? command) === "node") {
				nodeScript(data);
				return [after];
			}
			const masked = maskedShell(data.code);
			return analyze(
				masked.source,
				byteMapper(data),
				target,
				nesting + 1,
				program?.args ?? nested.args,
				after,
				masked.resolve ?? ((text) => text),
			).map(keepStreams);
		}

		const initial = {
			vars: new Map([
				["GITHUB_ENV", [githubEnv]],
				["RUNNER_TEMP", [runnerTemp]],
			]),
			functions: new Map(),
			files,
			stdin,
			args,
		};
		const paths = statements(parse(source).stmts, [initial], stdout, depth);
		// An unused helper may contain a direct suppression. Called helpers
		// were already checked with their actual arguments and caller's bindings.
		for (const { body, declared } of declarations) {
			if (!called.has(body))
				finish(statements([body], [declared], false, depth + 1));
		}
		return paths;
	}
	try {
		finish(
			analyze(
				script,
				(byte) => byte,
				false,
				0,
				initialArgs,
				{ files: new Map() },
				resolve,
			),
		);
	} catch (error) {
		if (error !== limit) throw error;
	}
}
