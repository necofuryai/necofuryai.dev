import ts from "typescript";
import { declarationOf } from "./warning-program.mjs";

// A missing field differs from a present field with an unknown value. Each
// field stores its source and the possible values assigned at that location.
const unknown = new Set([undefined]);
const missing = new Set([undefined]);
const objectAssign = Symbol("Object.assign");

function union(left, right) {
	if (left === right) return left;
	const values = left.union(right);
	if (values.size > 64) throw new RangeError("Too many config alternatives.");
	return values;
}

function concatenate(left, right) {
	if (left.size * right.size > 64) return unknown;
	const result = new Set();
	for (const a of left)
		for (const b of right)
			result.add(
				typeof a === "string" &&
					typeof b === "string" &&
					a.length + b.length <= 256
					? a + b
					: undefined,
			);
	return result;
}

function fields(map, key) {
	// An unresolved key or spread can supply any property not overridden later.
	return map.get(key) ?? map.get(undefined) ?? missing;
}

function property(keys, values, source) {
	const props = new Map();
	for (const key of keys) {
		const dynamic = typeof key !== "string";
		const entry = { values: dynamic ? unknown : values, source };
		props.set(
			dynamic ? undefined : key,
			new Set(dynamic || keys.size > 1 ? [entry, undefined] : [entry]),
		);
	}
	return props;
}

// A join keeps both paths. A spread replaces an earlier value only if the
// incoming object definitely contains that key on every path.
function combine(left, right, spread = false) {
	const result = new Map();
	for (const key of new Set([...left.keys(), ...right.keys()])) {
		const a = fields(left, key);
		const b = fields(right, key);
		result.set(
			key,
			spread && !b.has(undefined)
				? b
				: union(a, spread ? b.difference(missing) : b),
		);
	}
	return result;
}

function isMember(node) {
	return (
		ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)
	);
}

function isCommonJS(node) {
	if (!isMember(node) || !ts.isIdentifier(node.expression)) return false;
	const key = node.name ?? node.argumentExpression;
	if (!node.name && !ts.isStringLiteralLike(key)) return false;
	return (
		(node.expression.text === "module" && key.text === "exports") ||
		(node.expression.text === "exports" && key.text === "default")
	);
}

function unwrap(node) {
	return ts.isParenthesizedExpression(node) ||
		ts.isAssertionExpression(node) ||
		ts.isSatisfiesExpression(node) ||
		ts.isNonNullExpression(node)
		? unwrap(node.expression)
		: node;
}

function isConfigWrapper(checker, name, decl) {
	if (decl && ts.isImportSpecifier(decl))
		return (
			(decl.propertyName ?? decl.name).text === "defineConfig" &&
			["astro/config", "vite"].includes(
				decl.parent.parent.parent.moduleSpecifier.text,
			)
		);
	if (
		ts.isPropertyAccessExpression(name) &&
		name.name.text === "defineConfig"
	) {
		const ns = checker.getSymbolAtLocation(name.expression)?.declarations?.[0];
		return (
			ns &&
			ts.isNamespaceImport(ns) &&
			["astro/config", "vite"].includes(ns.parent.parent.moduleSpecifier.text)
		);
	}
	return !decl && name.text === "defineConfig";
}

// Track strings, function declarations, arrays and object identities only.
// Bindings and object fields are immutable across a fork, so aliases see
// writes without mutating sibling branches.
export function configFlow({ file, files, checker }) {
	let state = new Map();
	let scope = new Map();
	let remaining = 100_000;
	const active = new Set();
	const alternatives = new Map();
	const roots = [];
	const builtin = object();
	write(builtin, property(["assign"], new Set([objectAssign]), file));

	function charge(cost = 1) {
		remaining -= cost;
		if (remaining < 0)
			throw new RangeError("Config analysis exceeds its limit.");
	}

	// Keep a selected object distinct from its possible aliases. A write to
	// selected = dev ? a : b always updates selected, but only possibly a or b.
	// Capture fields before joining the stores, while each branch is precise.
	function choice(left, right, a, b) {
		const values = union(left, right);
		if (values.size !== 2 || left.size !== 1 || right.size !== 1) return values;
		const [x] = left;
		const [y] = right;
		if (!a.has(x) || !b.has(y)) return values;
		const selected = {};
		const candidates = union(
			alternatives.get(x) ?? left,
			alternatives.get(y) ?? right,
		);
		alternatives.set(selected, candidates);
		a.set(selected, combine(a.get(x), b.get(y)));
		return new Set([selected]);
	}

	function join(a, b) {
		if (!a || !b) return a ?? b;
		charge(b.size);
		for (const [key, right] of b) {
			const left = a.get(key);
			if (left === right || right instanceof Map) continue;
			a.set(key, left ? choice(left, right, a, b) : right);
		}
		for (const [key, right] of b) {
			const left = a.get(key);
			if (left === right || !(right instanceof Map)) continue;
			a.set(key, left ? combine(left, right) : right);
		}
		return a;
	}

	function either(first, second) {
		const before = state;
		charge(before.size);
		state = new Map(before);
		const a = first();
		const after = state;
		state = before;
		const b = second();
		const result = a && b ? choice(a, b, after, state) : undefined;
		state = join(after, state);
		return result;
	}

	function lookup(name) {
		// In JS, TypeScript may classify a require() binding as an import alias.
		const direct = checker.getSymbolAtLocation(name)?.declarations?.[0];
		const key = scope.get(direct) ?? direct;
		if (state.has(key)) return state.get(key);
		const decl = declarationOf(checker, name);
		if (name.text === "exports" && (!decl || isMember(decl)))
			return moduleExports(name.getSourceFile());
		if (!decl && name.text === "Object") return builtin;
		if (decl && ts.isFunctionDeclaration(decl)) return read(decl);
		return state.get(scope.get(decl) ?? decl) ?? unknown;
	}

	function select(objects, keys) {
		let result = new Set();
		for (const object of objects)
			for (const key of keys) {
				const map = state.get(object);
				if (!map) {
					result = union(result, unknown);
					continue;
				}
				// cfg[dynamic].logLevel may write to the same object as cfg.vite.
				const dynamic = typeof key !== "string";
				if (dynamic) result = union(result, unknown);
				charge(dynamic ? map.size : 1);
				for (const matches of dynamic ? map.values() : [fields(map, key)])
					for (const field of matches)
						result = union(result, field?.values ?? unknown);
			}
		return result;
	}

	function names(name) {
		return ts.isComputedPropertyName(name)
			? read(name.expression)
			: new Set([name.text]);
	}

	function keys(node) {
		return node.name
			? new Set([node.name.text])
			: read(node.argumentExpression);
	}

	function bind(decl, values) {
		if (ts.isIdentifier(decl.name)) {
			// A returned factory or hook keeps the parameter bindings of its call.
			if (active.size) scope.set(decl, {});
			state.set(scope.get(decl) ?? decl, values);
		} else if (ts.isObjectBindingPattern(decl.name))
			for (const item of decl.name.elements)
				bind(item, select(values, names(item.propertyName ?? item.name)));
	}

	function write(targets, props) {
		const affected = new Set(targets);
		for (const target of targets)
			for (const ref of alternatives.get(target) ?? []) affected.add(ref);
		charge(alternatives.size);
		for (const [selected, candidates] of alternatives)
			if (!candidates.isDisjointFrom(affected)) affected.add(selected);
		for (const target of affected) {
			const before = state.get(target);
			if (!before) continue;
			charge(before.size + props.size);
			const after = combine(before, props, true);
			const definite = targets.size === 1 && targets.has(target);
			state.set(target, definite ? after : combine(before, after));
		}
	}

	function spread(targets, objects, source) {
		let props;
		for (const object of objects) {
			const next = state.get(object) ?? property(unknown, unknown, source);
			props = props ? combine(props, next) : next;
		}
		write(targets, props);
	}

	function assign(node, values) {
		if (ts.isIdentifier(node)) {
			const decl = declarationOf(checker, node);
			if (decl) state.set(scope.get(decl) ?? decl, values);
		} else if (isCommonJS(node)) state.set(node.getSourceFile(), values);
		else if (isMember(node))
			write(read(node.expression), property(keys(node), values, node));
		return values;
	}

	function object() {
		const identity = {};
		state.set(identity, new Map());
		return new Set([identity]);
	}

	function moduleExports(module) {
		if (!state.has(module)) state.set(module, object());
		return state.get(module);
	}

	function invoke(target, args, site, visit) {
		if (target === objectAssign && args.length) {
			for (let i = 1; i < args.length; i++)
				spread(args[0], args[i], site.arguments[i]);
			return args[0];
		}
		// Only the inspector's synthetic hook callback is callable JS.
		if (typeof target === "function") {
			target(args[0] ?? unknown, site);
			return unknown;
		}
		const fn = target?.node;
		if (!fn?.body || active.has(fn)) return unknown;
		if (active.size >= 24)
			throw new RangeError("Too many nested config calls.");
		active.add(fn);
		const caller = scope;
		scope = new Map(target.scope);
		for (const [index, param] of fn.parameters.entries())
			bind(param, args[index] ?? read(param.initializer));
		const flow = { values: new Set(), visit };
		if (ts.isBlock(fn.body)) {
			statements(fn.body.statements, flow);
			if (state) {
				flow.values.add(undefined);
				visit?.(unknown, site);
			}
			state = join(flow.exits, state);
		} else {
			flow.values = read(fn.body);
			visit?.(flow.values, fn.body);
		}
		active.delete(fn);
		scope = caller;
		return flow.values;
	}

	function call(node) {
		const name = unwrap(node.expression);
		const fns = read(name);
		const args = node.arguments.map(read);
		const decl = checker.getSymbolAtLocation(name)?.declarations?.[0];
		if (
			name.text === "require" &&
			!decl &&
			node.arguments.length === 1 &&
			ts.isStringLiteralLike(node.arguments[0])
		)
			return lookup(node.arguments[0]);
		if (fns === unknown && isConfigWrapper(checker, name, decl))
			return new Set(
				[...(args[0] ?? unknown)].map((v) =>
					typeof v === "string" ? undefined : v,
				),
			);
		// Alternative helpers may mutate the same target. Each must see the
		// original state, even if a sibling sets a safe level unconditionally.
		const choices = [...fns];
		function next() {
			const fn = choices.pop();
			const branch = () => invoke(fn, args, node);
			return choices.length ? either(branch, next) : branch();
		}
		return next();
	}

	function read(node) {
		charge();
		if (!node) return unknown;
		if (ts.isStringLiteralLike(node)) return new Set([node.text]);
		if (ts.isIdentifier(node)) return lookup(node);
		if (ts.isFunctionLike(node)) return new Set([{ node, scope }]);
		if (ts.isAwaitExpression(node) || unwrap(node) !== node)
			return read(unwrap(node.expression));
		if (ts.isVoidExpression(node)) read(node.expression);
		if (ts.isConditionalExpression(node)) {
			read(node.condition);
			return either(
				() => read(node.whenTrue),
				() => read(node.whenFalse),
			);
		}
		if (ts.isBinaryExpression(node)) {
			const op = node.operatorToken.getText();
			if (op === "=") return assign(unwrap(node.left), read(node.right));
			const left = read(node.left);
			if (op === "+") return concatenate(left, read(node.right));
			if (["&&", "||", "??"].includes(op))
				return either(
					() => left,
					() => read(node.right),
				);
			if (["&&=", "||=", "??="].includes(op))
				return either(
					() => left,
					() => assign(node.left, read(node.right)),
				);
			const right = read(node.right);
			if (ts.isAssignmentExpression(node))
				return assign(unwrap(node.left), unknown);
			if (op === ",") return right;
		}
		if (ts.isTemplateExpression(node)) {
			let parts = new Set([node.head.text]);
			for (const span of node.templateSpans) {
				parts = concatenate(parts, read(span.expression));
				parts = concatenate(parts, new Set([span.literal.text]));
			}
			return parts;
		}
		if (ts.isObjectLiteralExpression(node)) {
			const target = object();
			for (const prop of node.properties) {
				if (ts.isSpreadAssignment(prop))
					spread(target, read(prop.expression), prop);
				else {
					const value = ts.isShorthandPropertyAssignment(prop)
						? prop.name
						: ts.isMethodDeclaration(prop)
							? prop
							: prop.initializer;
					write(target, property(names(prop.name), read(value), prop));
				}
			}
			return target;
		}
		if (ts.isArrayLiteralExpression(node)) {
			const items = node.elements.flatMap((item) => [
				...read(ts.isSpreadElement(item) ? item.expression : item),
			]);
			return new Set([items]);
		}
		if (isCommonJS(node)) return moduleExports(node.getSourceFile());
		if (isMember(node)) {
			const objects = read(node.expression);
			if (objects === unknown && node.name) return lookup(node.name);
			return select(objects, keys(node));
		}
		if (ts.isCallExpression(node)) return call(node);
		return unknown;
	}

	function statements(nodes, flow) {
		for (const node of nodes) {
			if (!state) break;
			statement(node, flow);
		}
	}

	function statement(node, flow) {
		charge();
		if (!node) return;
		if (ts.isVariableStatement(node)) {
			for (const decl of node.declarationList.declarations)
				bind(decl, read(decl.initializer));
		} else if (ts.isExpressionStatement(node)) read(node.expression);
		else if (ts.isExportAssignment(node)) {
			const values = read(node.expression);
			state.set(node, values);
		} else if (ts.isBlock(node)) statements(node.statements, flow);
		else if (ts.isIfStatement(node)) {
			read(node.expression);
			either(
				() => statement(node.thenStatement, flow),
				() => statement(node.elseStatement, flow),
			);
		} else if (ts.isTryStatement(node)) {
			either(
				() => statement(node.tryBlock, flow),
				() => statement(node.catchClause?.block, flow),
			);
			if (state) statement(node.finallyBlock, flow);
		} else if (ts.isReturnStatement(node) && flow.values) {
			const values = read(node.expression);
			flow.visit?.(values, node);
			flow.values = union(flow.values, values);
			flow.exits = join(flow.exits, state);
			state = undefined;
		} else if (ts.isBreakStatement(node) || ts.isContinueStatement(node)) {
			flow.breaks = join(flow.breaks, state);
			state = undefined;
		} else if (ts.isIterationStatement(node, false)) {
			const outer = flow.breaks;
			flow.breaks = undefined;
			either(
				() => statement(node.statement, flow),
				() => {},
			);
			state = join(flow.breaks, state);
			flow.breaks = outer;
		} else if (ts.isSwitchStatement(node)) {
			read(node.expression);
			const entry = state;
			const clauses = node.caseBlock.clauses;
			const outer = flow.breaks;
			flow.breaks = undefined;
			state = undefined;
			for (const clause of clauses) {
				charge(entry.size);
				state = join(new Map(entry), state);
				statements(clause.statements, flow);
			}
			state = join(flow.breaks, state);
			if (!clauses.some(ts.isDefaultClause)) state = join(state, entry);
			flow.breaks = outer;
		}
	}

	for (const module of files) statements(module.statements, {});
	for (const node of file.statements) {
		if (ts.isExportAssignment(node))
			roots.push([state.get(node), node.expression]);
		if (ts.isExportDeclaration(node))
			for (const spec of node.exportClause?.elements ?? [])
				if (spec.name.text === "default") roots.push([lookup(spec.name), spec]);
		if (
			ts.isFunctionDeclaration(node) &&
			node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)
		)
			roots.push([read(node), node]);
	}
	if (state.has(file)) roots.push([state.get(file), file]);

	function hook(fn, astroConfig, update) {
		const before = state;
		charge(before.size);
		state = new Map(before);
		const context = object();
		const config = astroConfig ? new Set([astroConfig]) : object();
		if (astroConfig)
			state.set(
				astroConfig,
				combine(
					property(["vite"], object(), fn.node),
					state.get(astroConfig),
					true,
				),
			);
		write(context, property(["config"], config, fn.node));
		write(context, property(["updateConfig"], new Set([update]), fn.node));
		invoke(fn, [context], fn.node);
		update(config, fn.node);
		state = before;
	}

	function inspect(visit) {
		for (const [values, source] of roots)
			for (const root of values) {
				const before = state;
				charge(before.size);
				state = new Map(before);
				if (root?.node?.body) invoke(root, [], source, visit);
				else visit([root], source);
				state = before;
			}
	}

	return {
		inspect,
		hook,
		isObject: (value) => state.has(value),
		fields: (value, key) => fields(state.get(value), key),
	};
}
