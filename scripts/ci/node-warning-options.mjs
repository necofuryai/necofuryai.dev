import ts from "typescript";
import { checkCommands } from "./warning-options.mjs";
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
const environment = new Map();
const writeFile = Symbol("writeFile");
const writers = new Map([
	["writeFile", [writeFile]],
	["writeFileSync", [writeFile]],
]);
writers.set("promises", [new Map([["writeFile", [writeFile]]])]);
const runtime = new Map([
	["env", [environment]],
	["execPath", ["node"]],
	["execArgv", [[]]],
]);
const unknown = [unknownWord];
// An unbound argument can simply be forwarded by a wrapper. An argument
// lost to the analysis limit must never make an identified launch pass.
const overLimit = Object.freeze({});
const truncated = [overLimit];

function builtin(name) {
	switch (name?.replace(/^node:/, "")) {
		case "process":
			return [runtime];
		case "child_process":
			return [methods];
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
	{ checkWrite, checkNested } = {},
) {
	const { checker, files } = createWarningProgram(filename, source, readSource);
	const calls = new Map();
	const writes = new Map();
	const mutations = new Map();
	const sinks = [];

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
			if (!decl || ts.isIdentifier(decl))
				return node.text === "process" ? [runtime] : unknown;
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
			if (ts.isParameter(decl)) {
				const index = decl.parent.parameters.indexOf(decl);
				const callers =
					decl.parent === scope ? [invocation] : (calls.get(decl.parent) ?? []);
				for (const caller of callers)
					alternatives.push(caller.arguments[index]);
			}
			let result = distinct(
				[decl.initializer, ...alternatives].filter(Boolean).flatMap(values),
			);
			// A branch may append flags or populate a local env before launch.
			// Keep the unchanged alternative too. Never mutate a shared binding.
			for (const change of mutations.get(decl) ?? []) {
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
				(name === "require" && !declarationOf(checker, callee)) ||
				callee.kind === ts.SyntaxKind.ImportKeyword
			)
				return builtin(arg?.text);
			// Only the package name is needed for fork(cli, args) in local-worker.
			// Never resolve a package, read a path or execute imported code here.
			if (name === "import.meta.resolve" || name === "require.resolve")
				return values(arg).map((value) => `/${text(value)}`);
			if (name === "fileURLToPath") return values(arg);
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
	for (const node of sinks) {
		const messages = new Set();
		function issue(message) {
			if (!message || messages.has(message)) return;
			messages.add(message);
			const file = node.getSourceFile();
			const { line } = file.getLineAndCharacterOfPosition(node.getStart());
			report(line + 1, message, file.fileName);
		}
		function checkEnv(obj) {
			if (!(obj instanceof Map)) return;
			for (const key of warningEnvironmentKeys)
				for (const value of obj.get(key) ?? [])
					issue(environmentIssue(key, text(value)));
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
				if (targets.includes(runtime) && key === "env")
					for (const obj of values(node.right)) checkEnv(obj);
			}
			continue;
		}
		const [command, second, third] = node.arguments;
		if (
			node.expression.getText() === "Object.assign" &&
			values(command).includes(environment)
		)
			for (const arg of node.arguments.slice(1)) values(arg).forEach(checkEnv);
		function checkLaunch(method, evaluate) {
			function launchValues(expr) {
				const choices = evaluate(expr);
				if (choices === truncated)
					issue(
						"Cannot verify Node.js launch options within the analysis limits.",
					);
				return choices;
			}
			if (method === writeFile) {
				if (checkWrite)
					for (const path of evaluate(command)) {
						for (const source of evaluate(second))
							issue(checkWrite(path, source));
					}
				return;
			}
			const shell = ["exec", "execSync"].includes(method.description);
			const fork = method.description === "fork";
			for (const [executable, argv] of shell
				? [[command]]
				: pairs(command, second)) {
				for (const program of launchValues(executable)) {
					if (typeof program !== "string") continue;
					if (shell) {
						if (program.length > 32768 || program.includes(unknownWord))
							continue;
						if (checkNested) checkNested(["sh", "-c", program], issue);
						else checkCommands(program, (_, message) => issue(message));
					} else {
						for (const args of launchValues(argv)) {
							if (!Array.isArray(args)) continue;
							const fields = [program, ...args];
							issue(commandIssue(fields));
							if (!fork) checkNested?.(fields, issue);
						}
					}
				}
			}
			for (const option of shell ? [second] : [second, third]) {
				for (const obj of launchValues(option)) {
					if (!(obj instanceof Map)) continue;
					obj.get("env")?.forEach(checkEnv);
					if (fork)
						for (const args of obj.get("execArgv") ?? [])
							issue(
								commandIssue([
									"node",
									...(Array.isArray(args) ? args : unknown),
								]),
							);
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
}
