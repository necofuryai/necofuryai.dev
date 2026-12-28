import { posix } from "node:path";
import ts from "typescript";
import {
	generatedFiles,
	githubEnv,
	javascriptDataURL,
} from "./generated-node.mjs";
import { checkCommands, scriptTarget } from "./warning-options.mjs";
import {
	commandIssue,
	environmentIssue,
	unknownWord,
	warningEnvironmentKeys,
} from "./warning-policy.mjs";
import { createWarningProgram, declarationOf } from "./warning-program.mjs";

// Builtins have distinct identities. An example object with a method called
// spawn or a local parameter named process is not a Node.js warning control.
const methods = new Map(
	[
		"spawn",
		"spawnSync",
		"execFile",
		"execFileSync",
		"exec",
		"execSync",
		"fork",
	].map((name) => [name, [Symbol(name)]]),
);
const environment = new Map([["GITHUB_ENV", [githubEnv]]]);
const writeFile = Symbol("writeFile");
const appendFile = Symbol("appendFile");
const writers = new Map([
	["writeFile", [writeFile]],
	["writeFileSync", [writeFile]],
	["appendFile", [appendFile]],
	["appendFileSync", [appendFile]],
]);
writers.set("promises", [
	new Map([
		["writeFile", [writeFile]],
		["appendFile", [appendFile]],
	]),
]);
const runCode = Symbol("runCode");
const constructFunction = Symbol("Function");
const vm = new Map(
	[
		"runInThisContext",
		"runInNewContext",
		"runInContext",
		"Script",
		"compileFunction",
		"SourceTextModule",
	].map((name) => [name, [runCode]]),
);
const worker = Symbol("Worker");
const workers = new Map([["Worker", [worker]]]);
const exportVariable = Symbol("exportVariable");
const core = new Map([["exportVariable", [exportVariable]]]);
const loadModule = Symbol("require");
const importModule = Symbol("import");
const constructURL = Symbol("URL");
const joinPath = Symbol("path.join");
const pathModule = new Map([["join", [joinPath]]]);
const runtime = new Map([
	["env", [environment]],
	["execPath", ["node"]],
	["execArgv", [[]]],
]);
const globals = new Map([
	["process", [runtime]],
	["eval", [runCode]],
	["Function", [constructFunction]],
	["URL", [constructURL]],
]);
const unknown = [unknownWord];
// An unbound argument can simply be forwarded by a wrapper. An argument
// lost to the analysis limit must never make an identified launch pass.
const overLimit = Object.freeze({});
const truncated = [overLimit];

function builtin(name) {
	if (typeof name !== "string") return unknown;
	switch (name.replace(/^node:/, "")) {
		case "process":
			return [runtime];
		case "child_process":
			return [methods];
		case "vm":
			return [vm];
		case "worker_threads":
			return [workers];
		case "@actions/core":
			return [core];
		case "url":
			return [new Map([["URL", [constructURL]]])];
		case "path":
		case "path/posix":
			return [pathModule];
		case "fs":
		case "fs/promises":
			return [writers];
		default:
			return unknown;
	}
}

function distinct(items) {
	const values = [...new Set(items)];
	if (values.length > 64 || values.includes(overLimit)) return truncated;
	return values.length ? values : unknown;
}

function combine(left, right, merge) {
	if (
		left === truncated ||
		right === truncated ||
		left.length * right.length > 64
	)
		return truncated;
	return distinct(left.flatMap((a) => right.map((b) => merge(a, b))));
}

function text(value) {
	return typeof value === "string" ? value : unknownWord;
}

function concatenate(a, b) {
	const value = text(a) + text(b);
	return value.length <= 32768 ? value : unknownWord;
}

function member(node) {
	return (
		ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)
	);
}

function functionOf(checker, callee) {
	if (!ts.isIdentifier(callee) && !ts.isPropertyAccessExpression(callee))
		return;
	const decl = declarationOf(checker, callee.name ?? callee);
	if (!decl) return;
	if (ts.isFunctionDeclaration(decl)) return decl;
	if (decl.initializer && ts.isFunctionLike(decl.initializer))
		return decl.initializer;
}

export function checkNodeWarnings(
	filename,
	source,
	report,
	readSource,
	{ checkWrite, checkNested, githubScript = false } = {},
) {
	const { checker, files } = createWarningProgram(filename, source, readSource);
	const calls = new Map();
	const writes = new Map();
	const mutations = new Map();
	const sinks = [];
	const generated = generatedFiles((condition) => {
		const decl = declarationOf(checker, condition);
		if (!writes.has(decl) && !mutations.has(decl))
			return decl ?? condition.text;
	});

	function remember(index, decl, value) {
		if (!decl) return;
		if (!index.has(decl)) index.set(decl, []);
		index.get(decl).push(value);
	}

	function mutation(target, node) {
		if (ts.isIdentifier(target))
			remember(mutations, declarationOf(checker, target), node);
	}

	// Visit every branch, including helper bodies. Keep direct call arguments
	// and alternative assignments without running a condition or a helper.
	function collect(node) {
		if (
			ts.isNewExpression(node) ||
			ts.isImportDeclaration(node) ||
			ts.isExportDeclaration(node)
		)
			sinks.push(node);
		if (ts.isCallExpression(node)) {
			sinks.push(node);
			remember(calls, functionOf(checker, node.expression), node);
			if (
				ts.isPropertyAccessExpression(node.expression) &&
				["push", "unshift"].includes(node.expression.name.text)
			)
				mutation(node.expression.expression, node);
		}
		if (ts.isBinaryExpression(node) && ts.isAssignmentExpression(node, false)) {
			if (ts.isIdentifier(node.left))
				remember(writes, declarationOf(checker, node.left), node.right);
			else if (member(node.left)) {
				sinks.push(node);
				mutation(node.left.expression, node);
			}
		}
		ts.forEachChild(node, collect);
	}
	for (const file of files) collect(file);

	// A later write in the same function cannot affect a direct use. Keep
	// writes from closures, whose execution order is not known statically.
	function before(decl, use) {
		return (writes.get(decl) ?? []).filter(
			(value) =>
				value.pos < use.pos ||
				value.getSourceFile() !== use.getSourceFile() ||
				ts.findAncestor(value, ts.isFunctionLike) !==
					ts.findAncestor(use, ts.isFunctionLike),
		);
	}

	// Only correlate simple, matching branch assignments. Never infer that
	// unrelated conditions or two calls to the same predicate have equal results.
	function branches(node) {
		if (!node) return;
		const decl = ts.isIdentifier(node)
			? declarationOf(checker, node)
			: undefined;
		if (mutations.has(decl)) return;
		const changes = before(decl, node);
		if (!changes.length) {
			const value = decl?.initializer ?? node;
			if (
				ts.isConditionalExpression(value) &&
				ts.isIdentifier(value.condition)
			) {
				const binding = declarationOf(checker, value.condition);
				if (writes.has(binding)) return;
				const key = binding ?? value.condition.text;
				return new Map([
					[key, value.whenTrue],
					[false, value.whenFalse],
				]);
			}
			return;
		}
		if (changes.length > 64) return;
		const choices = new Map();
		let group;
		for (const value of changes) {
			const stmt = value.parent.parent;
			if (!ts.isExpressionStatement(stmt)) return;
			const arm = ts.isBlock(stmt.parent) ? stmt.parent : stmt;
			const clause = ts.isCaseOrDefaultClause(arm.parent);
			const owner = clause ? arm.parent.parent : arm.parent;
			if ((!clause && !ts.isIfStatement(owner)) || (group && owner !== group))
				return;
			group = owner;
			choices.set(clause ? arm.parent : arm, value);
		}
		if (
			decl.initializer &&
			(ts.isIfStatement(group)
				? choices.size < 2
				: !group.clauses.some(ts.isDefaultClause) ||
					choices.size < group.clauses.length)
		)
			choices.set(null, decl.initializer);
		return choices;
	}

	function pairs(command, args) {
		const commands = branches(command);
		const flags = branches(args);
		if (flags && !commands)
			return [...flags.values()].map((value) => [command, value]);
		if (commands && !flags)
			return [...commands.values()].map((value) => [value, args]);
		if (
			flags &&
			commands.size === flags.size &&
			[...commands.keys()].every((key) => flags.has(key))
		)
			return [...commands].map(([key, value]) => [value, flags.get(key)]);
		return [[command, args]];
	}

	function resolver(scope, invocation) {
		const cache = new Map();
		let depth = 0;

		function values(node) {
			if (!node || depth >= 48) return unknown;
			if (!cache.has(node)) {
				cache.set(node, unknown);
				depth++;
				cache.set(node, resolve(node));
				depth--;
			}
			return cache.get(node);
		}

		function keys(node) {
			return ts.isElementAccessExpression(node)
				? values(node.argumentExpression)
				: [node.name.text];
		}

		function select(objects, names) {
			return distinct(
				objects.flatMap((obj) =>
					names.flatMap((key) =>
						obj instanceof Map ? (obj.get(key) ?? unknown) : unknown,
					),
				),
			);
		}

		function identifier(node) {
			const decl = declarationOf(checker, node);
			// In JS files TypeScript can bind a top-level property write to the
			// bare identifier itself. A local process binding still takes precedence.
			if (!decl || ts.isIdentifier(decl)) {
				if (node.text === "require") return [loadModule];
				if (node.text === "globalThis" || node.text === "global")
					return [globals];
				if (githubScript && node.text === "core") return [core];
				return globals.get(node.text) ?? unknown;
			}
			if (
				ts.isImportSpecifier(decl) ||
				ts.isImportClause(decl) ||
				ts.isNamespaceImport(decl)
			) {
				const statement = ts.findAncestor(decl, ts.isImportDeclaration);
				const module = builtin(statement?.moduleSpecifier.text);
				const key = (decl.propertyName ?? decl.name)?.text;
				return ts.isImportSpecifier(decl) && key !== "default"
					? select(module, [key])
					: module;
			}
			if (ts.isBindingElement(decl)) {
				const object = decl.parent.parent.initializer;
				return select(values(object), [(decl.propertyName ?? decl.name).text]);
			}
			const alternatives = before(decl, node);
			// A direct assignment in the enclosing block replaces an earlier
			// destination or program. Keep conditional writes as alternatives.
			const replacement = alternatives.findLastIndex((value) => {
				const statement = value.parent.parent;
				return (
					value.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
					ts.isExpressionStatement(statement) &&
					(ts.isBlock(statement.parent) || ts.isSourceFile(statement.parent)) &&
					statement.end <= node.pos &&
					ts.findAncestor(node, (ancestor) => ancestor === statement.parent) &&
					ts.findAncestor(node, ts.isFunctionLike) ===
						ts.findAncestor(statement, ts.isFunctionLike)
				);
			});
			if (replacement >= 0) alternatives.splice(0, replacement);
			else if (ts.isParameter(decl)) {
				const index = decl.parent.parameters.indexOf(decl);
				const callers =
					decl.parent === scope ? [invocation] : (calls.get(decl.parent) ?? []);
				for (const caller of callers)
					alternatives.push(caller.arguments[index]);
			}
			if (replacement < 0 && decl.initializer)
				alternatives.unshift(decl.initializer);
			let result = distinct(alternatives.filter(Boolean).flatMap(values));
			// A branch may append flags or populate a local env before launch.
			// Keep the unchanged alternative too. Never mutate a shared binding.
			for (const change of mutations.get(decl) ?? []) {
				if (
					replacement >= 0 &&
					change.pos < alternatives[0].pos &&
					change.getSourceFile() === node.getSourceFile()
				)
					continue;
				if (
					change.pos >= node.pos &&
					change.getSourceFile() === node.getSourceFile()
				)
					continue;
				if (ts.isCallExpression(change)) {
					const front = change.expression.name.text === "unshift";
					const added = combine(
						result,
						array(change.arguments),
						(args, extra) => {
							if (!Array.isArray(args) || !Array.isArray(extra))
								return unknownWord;
							if (args.length + extra.length > 256) return overLimit;
							return front ? extra.concat(args) : args.concat(extra);
						},
					);
					// Consecutive unconditional pushes are a single path, not
					// independent alternatives that double at every call.
					const use = ts.findAncestor(node, ts.isStatement);
					result =
						ts.isExpressionStatement(change.parent) &&
						change.parent.parent === use?.parent
							? added
							: distinct([...result, ...added]);
				} else {
					const names = keys(change.left).filter(
						(key) =>
							warningEnvironmentKeys.includes(key) ||
							key === "env" ||
							key === "cwd" ||
							key === "shell" ||
							key === "eval" ||
							key === "execArgv",
					);
					if (!names.length) continue;
					const updated = combine(result, names, (obj, key) =>
						obj instanceof Map && obj !== environment
							? new Map(obj).set(key, values(change.right))
							: obj,
					);
					result = distinct([...result, ...updated]);
				}
				if (result === unknown || result === truncated) break;
			}
			return result;
		}

		function array(items) {
			let result = [[]];
			for (const item of items) {
				const spread = ts.isSpreadElement(item);
				// A public wrapper may forward arbitrary arguments. Check direct
				// callers when available and still inspect its own explicit flags.
				if (spread && ts.isIdentifier(item.expression)) {
					const decl = declarationOf(checker, item.expression);
					if (
						decl &&
						ts.isParameter(decl) &&
						!decl.initializer &&
						!calls.has(decl.parent)
					)
						continue;
				}
				const options = values(spread ? item.expression : item);
				result = combine(result, options, (prefix, value) => {
					if (!Array.isArray(prefix)) return unknownWord;
					const args = prefix.concat(
						spread && Array.isArray(value) ? value : text(value),
					);
					return args.length <= 256 ? args : overLimit;
				});
			}
			return result;
		}

		function object(node) {
			if (node.properties.length > 256) return truncated;
			let result = [new Map()];
			for (const prop of node.properties) {
				if (ts.isSpreadAssignment(prop)) {
					result = combine(result, values(prop.expression), (obj, spread) =>
						spread instanceof Map ? new Map([...obj, ...spread]) : obj,
					);
				} else {
					const names = ts.isComputedPropertyName(prop.name)
						? values(prop.name.expression)
						: [prop.name.text];
					const field = values(
						ts.isShorthandPropertyAssignment(prop)
							? prop.name
							: prop.initializer,
					);
					result = combine(result, names, (obj, key) =>
						new Map(obj).set(key, field),
					);
				}
				if (result === unknown) break;
			}
			return result;
		}

		function call(node) {
			const [arg] = node.arguments;
			const callee = node.expression;
			const name = callee.getText();
			if (
				callee.kind === ts.SyntaxKind.ImportKeyword ||
				values(callee).includes(loadModule)
			)
				return distinct(values(arg).flatMap(builtin));
			if (values(callee).includes(joinPath))
				return array(node.arguments).map((parts) => {
					if (
						!Array.isArray(parts) ||
						parts.some((part) => part.includes(unknownWord))
					)
						return unknownWord;
					if (
						parts.reduce((length, part) => length + part.length + 1, 0) > 32768
					)
						return unknownWord;
					return posix.join(...parts);
				});
			if (ts.isPropertyAccessExpression(callee) && callee.name.text === "join")
				return combine(
					values(callee.expression),
					arg ? values(arg) : [","],
					(items, delimiter) => {
						if (!Array.isArray(items)) return unknownWord;
						const separator = text(delimiter);
						const size =
							items.reduce((length, item) => length + item.length, 0) +
							separator.length * (items.length - 1);
						return size <= 32768 ? items.join(separator) : overLimit;
					},
				);
			// Only the package name is needed for fork(cli, args) in local-worker.
			// Never resolve a package, read a path or execute imported code here.
			if (name === "import.meta.resolve" || name === "require.resolve")
				return values(arg).map((value) => `/${text(value)}`);
			if (name === "fileURLToPath")
				return values(arg).map((path) =>
					text(path).replace(/^file:(?:\/\/)?/, ""),
				);
			const fn = functionOf(checker, callee);
			if (!fn?.body) return unknown;
			if (!ts.isBlock(fn.body)) return values(fn.body);
			const returns = [];
			function visit(child) {
				if (ts.isReturnStatement(child)) returns.push(child.expression);
				else if (!ts.isFunctionLike(child)) ts.forEachChild(child, visit);
			}
			visit(fn.body);
			return distinct(returns.flatMap(values));
		}

		function resolve(node) {
			if (node.kind === ts.SyntaxKind.ImportKeyword) return [importModule];
			if (
				ts.isNewExpression(node) &&
				values(node.expression).includes(constructURL)
			) {
				const [path, base] = node.arguments ?? [];
				return values(path).map((value) => {
					if (typeof value !== "string" || value.includes(unknownWord))
						return unknownWord;
					if (/^(?:data|file):/i.test(value)) return value;
					if (base?.getText() !== "import.meta.url") return unknownWord;
					const directory = posix.dirname(node.getSourceFile().fileName);
					return `file:${posix.isAbsolute(value) ? value : posix.join(directory, value)}`;
				});
			}
			if (
				node.kind === ts.SyntaxKind.TrueKeyword ||
				node.kind === ts.SyntaxKind.FalseKeyword
			)
				return [node.getText()];
			if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node))
				return [node.text];
			if (ts.isIdentifier(node)) return identifier(node);
			if (
				ts.isParenthesizedExpression(node) ||
				ts.isAssertionExpression(node) ||
				ts.isNonNullExpression(node) ||
				ts.isSatisfiesExpression(node) ||
				ts.isAwaitExpression(node)
			)
				return values(node.expression);
			if (ts.isConditionalExpression(node))
				return distinct([...values(node.whenTrue), ...values(node.whenFalse)]);
			if (ts.isBinaryExpression(node)) {
				const op = node.operatorToken.getText();
				if (op === ",") return values(node.right);
				if (op === "+")
					return combine(values(node.left), values(node.right), concatenate);
				if (["||", "??", "&&"].includes(op))
					return distinct([...values(node.left), ...values(node.right)]);
			}
			if (ts.isTemplateExpression(node)) {
				let result = [node.head.text];
				for (const span of node.templateSpans) {
					result = combine(result, values(span.expression), concatenate);
					result = result.map((value) => concatenate(value, span.literal.text));
				}
				return result;
			}
			if (ts.isObjectLiteralExpression(node)) return object(node);
			if (ts.isArrayLiteralExpression(node)) return array(node.elements);
			if (member(node)) return select(values(node.expression), keys(node));
			if (ts.isCallExpression(node)) return call(node);
			return unknown;
		}
		return { values, keys };
	}

	const { values, keys } = resolver();
	const diagnostics = new Map();
	for (const node of sinks) {
		function issue(message) {
			if (!message) return;
			if (!diagnostics.has(node)) diagnostics.set(node, new Set());
			diagnostics.get(node).add(message);
		}
		function checkEnv(obj) {
			if (!(obj instanceof Map)) return;
			for (const key of warningEnvironmentKeys)
				for (const value of obj.get(key) ?? [])
					issue(environmentIssue(key, text(value)));
		}
		function checkProcess(key, field) {
			if (key === "env") field.forEach(checkEnv);
			if (
				key === "noDeprecation" &&
				field.some((value) => !["false", "0", ""].includes(value))
			)
				issue(
					"Keep Node.js deprecation warnings visible. Remove process.noDeprecation or set it to false.",
				);
		}
		if (ts.isBinaryExpression(node)) {
			const targets = values(node.left.expression);
			for (const key of keys(node.left)) {
				if (
					targets.includes(environment) &&
					warningEnvironmentKeys.includes(key)
				)
					for (const value of values(node.right))
						issue(environmentIssue(key, text(value)));
				if (targets.includes(runtime)) checkProcess(key, values(node.right));
			}
			continue;
		}
		function script(command, code, args = []) {
			if (typeof code !== "string" || !code || code === unknownWord) return;
			if (code.length > 32768) throw new RangeError();
			if (command === "node") checkNested?.(["node", "-e", code], issue);
			else if (checkNested)
				checkNested(
					["sh", "-c", code, ...(args.length ? ["sh", ...args] : [])],
					issue,
					onLaunch,
				);
			else
				checkCommands(code, (_, message) => issue(message), undefined, {
					onLaunch,
					args,
				});
		}
		let generatedDepth = 0;
		let directories;
		function onLaunch(argv) {
			const target = scriptTarget(argv);
			if (!target) return;
			for (const source of generated.read(node, target.path, directories)) {
				if (++generatedDepth > 8) throw new RangeError();
				script(target.command, source, target.args);
				generatedDepth--;
			}
		}
		if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
			if (!node.isTypeOnly && !node.importClause?.isTypeOnly)
				script("node", javascriptDataURL(node.moduleSpecifier?.text));
			continue;
		}
		const [command, second, third] = node.arguments ?? [];
		if (
			ts.isCallExpression(node) &&
			node.expression.getText() === "Object.assign" &&
			!declarationOf(checker, node.expression.expression)
		) {
			const targets = values(command);
			for (const arg of node.arguments.slice(1)) {
				for (const obj of values(arg)) {
					if (targets.includes(environment)) checkEnv(obj);
					if (targets.includes(runtime) && obj instanceof Map)
						for (const [key, field] of obj) checkProcess(key, field);
				}
			}
		}
		function checkLaunch(method, evaluate) {
			function launchValues(expr) {
				const choices = evaluate(expr);
				if (choices === truncated)
					issue(
						"Cannot verify Node.js launch options within the analysis limits.",
					);
				return choices;
			}
			if (method === constructURL || method === joinPath) return;
			if (method === runCode || method === constructFunction) {
				const code = method === runCode ? command : node.arguments?.at(-1);
				// Direct eval inherits local names. Function only receives its own
				// parameters. Preserve known shadows when parsing the embedded body.
				const shadows = [];
				for (const [name, builtin] of [
					["process", runtime],
					["require", loadModule],
				]) {
					let binding;
					if (node.expression.getText() === "eval") {
						const symbol = checker.resolveName(
							name,
							node,
							ts.SymbolFlags.Value,
							false,
						);
						binding = (symbol?.valueDeclaration ?? symbol?.declarations?.[0])
							?.name;
						if (!binding || !ts.isIdentifier(binding)) continue;
					} else if (
						method === constructFunction &&
						ts.isCallExpression(node.parent) &&
						node.parent.expression === node
					) {
						const index = node.arguments
							?.slice(0, -1)
							.findIndex(
								(param) => ts.isStringLiteralLike(param) && param.text === name,
							);
						if (index === undefined || index < 0) continue;
						binding = node.parent.arguments[index];
					} else continue;
					if (!evaluate(binding).includes(builtin)) shadows.push(name);
				}
				for (const source of launchValues(code)) {
					if (typeof source !== "string" || source === unknownWord) continue;
					script(
						"node",
						shadows.length
							? `function scope(${shadows.join(",")}) {\n${source}\n}`
							: source,
					);
				}
				return;
			}
			if (method === importModule || method === loadModule) {
				for (const path of evaluate(command)) {
					if (typeof path !== "string") continue;
					if (method === importModule) script("node", javascriptDataURL(path));
					if (!/^(?:\.\.?\/|\/|file:)/.test(path)) continue;
					const relative = path.startsWith(".")
						? posix.join(posix.dirname(node.getSourceFile().fileName), path)
						: path;
					for (const source of generated.read(node, relative))
						script("node", source);
				}
				return;
			}
			if (method === exportVariable) {
				for (const [key, value] of pairs(command, second))
					for (const name of evaluate(key))
						for (const setting of evaluate(value))
							issue(environmentIssue(name, text(setting)));
				return;
			}
			if (method === writeFile || method === appendFile) {
				const append =
					method === appendFile ||
					evaluate(third).some(
						(obj) =>
							obj instanceof Map &&
							obj.get("flag")?.some((flag) => text(flag).startsWith("a")),
					);
				const choices = pairs(command, second);
				for (const [target, data] of choices) {
					const paths = evaluate(target);
					const sources = evaluate(data);
					if (checkWrite)
						for (const path of paths)
							for (const source of sources) issue(checkWrite(path, source));
					generated.write(
						node,
						paths,
						sources.map(text),
						append,
						issue,
						choices.length > 1,
					);
				}
				return;
			}
			const exec = ["exec", "execSync"].includes(method.description);
			const fork = method.description === "fork";
			let shell = exec;
			let workerEval = false;
			const options = (exec || method === worker ? [second] : [second, third])
				.flatMap(launchValues)
				.filter((obj) => obj instanceof Map);
			directories =
				method !== worker && options.length
					? distinct(options.flatMap((obj) => obj.get("cwd") ?? ["."]))
					: undefined;
			for (const obj of options) {
				obj.get("env")?.forEach(checkEnv);
				if (fork || method === worker) {
					for (const args of obj.get("execArgv") ?? []) {
						const flags = ["node", ...(Array.isArray(args) ? args : unknown)];
						issue(commandIssue(flags));
						checkNested?.(flags, issue, onLaunch);
					}
					if (obj.get("eval")?.includes("true")) workerEval = true;
				} else if (obj.get("shell")?.includes("true")) shell = true;
			}
			if (method === worker || fork) {
				for (const program of launchValues(command)) {
					if (method === worker && workerEval) script("node", program);
					else {
						if (method === worker) script("node", javascriptDataURL(program));
						for (const source of generated.read(node, program, directories))
							script("node", source);
					}
				}
				if (method === worker) return;
			}
			if (exec) {
				for (const program of launchValues(command)) script("sh", program);
				return;
			}
			for (const [executable, argv] of pairs(command, second)) {
				for (const program of launchValues(executable)) {
					if (typeof program !== "string") continue;
					for (const args of launchValues(argv)) {
						const fields = [program, ...(Array.isArray(args) ? args : [])];
						if (shell) script("sh", fields.join(" "));
						else {
							issue(commandIssue(fields));
							if (fork) continue;
							onLaunch(fields);
							if (Array.isArray(args)) checkNested?.(fields, issue, onLaunch);
						}
					}
				}
			}
		}
		// Keep the executable and arguments of a direct wrapper call paired.
		// For example, echo's data cannot become another invocation's Node flags.
		for (const method of values(node.expression)) {
			if (typeof method !== "symbol") continue;
			const scope = ts.findAncestor(node, ts.isFunctionLike);
			const callers = calls.get(scope);
			if (callers?.length > 1 && callers.length <= 64) {
				for (const caller of callers)
					checkLaunch(method, resolver(scope, caller).values);
			} else checkLaunch(method, values);
		}
	}
	generated.checkEnvironment();
	for (const node of sinks) {
		if (!diagnostics.has(node)) continue;
		const file = node.getSourceFile();
		const { line } = file.getLineAndCharacterOfPosition(node.getStart());
		for (const message of diagnostics.get(node))
			report(line + 1, message, file.fileName);
	}
}
