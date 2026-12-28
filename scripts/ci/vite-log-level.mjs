import { basename } from "node:path";
import ts from "typescript";

// Bind local constants and shorthand properties without loading any imports.
function localSymbols(file) {
	const options = { allowJs: true, noLib: true, noResolve: true, types: [] };
	const program = ts.createProgram([file.fileName], options, {
		...ts.createCompilerHost(options),
		getSourceFile: (name) => (name === file.fileName ? file : undefined),
		directoryExists: () => false,
		fileExists: () => false,
		readFile: () => undefined,
	});
	return program.getTypeChecker();
}

function exportedConfig(statement) {
	if (ts.isExportAssignment(statement)) return statement.expression;
	if (ts.isExportDeclaration(statement) && !statement.moduleSpecifier)
		return statement.exportClause?.elements?.find(
			(specifier) => specifier.name.text === "default",
		)?.propertyName;
	if (
		ts.isFunctionDeclaration(statement) &&
		statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)
	)
		return statement;
	if (!ts.isExpressionStatement(statement)) return;
	const expr = statement.expression;
	if (
		ts.isBinaryExpression(expr) &&
		expr.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
		["module.exports", "exports.default"].includes(expr.left.getText())
	)
		return expr.right;
}

function localValue(checker, node) {
	const symbol = ts.isShorthandPropertyAssignment(node.parent)
		? checker.getShorthandAssignmentValueSymbol(node.parent)
		: checker.getSymbolAtLocation(node);
	const decl = symbol?.valueDeclaration;
	if (!decl) return;
	if (ts.isFunctionDeclaration(decl)) return decl;
	if (ts.isVariableDeclaration(decl) && decl.parent.flags & ts.NodeFlags.Const)
		return decl.initializer;
}

function isDefineConfig(checker, callee) {
	if ((callee.name ?? callee).text === "defineConfig") return true;
	const decl = checker.getSymbolAtLocation(callee)?.declarations?.[0];
	return (
		decl &&
		ts.isImportSpecifier(decl) &&
		decl.propertyName?.text === "defineConfig"
	);
}

function visitReturns(body, visit) {
	if (ts.isReturnStatement(body)) visit(body.expression);
	else if (!ts.isFunctionLike(body))
		ts.forEachChild(body, (child) => visitReturns(child, visit));
}

function initializer(prop) {
	return ts.isShorthandPropertyAssignment(prop) ? prop.name : prop.initializer;
}

const unknown = new Set([undefined]);

// Bound both the number of string combinations and their length. Repeated
// concatenations can double either at each step, even with cached operands.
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

function localOptions(checker) {
	const cache = new Map();
	const selections = new Map();

	// Only resolve strings and local references. Retain object and function
	// nodes for config traversal, and use undefined for unverified values.
	function values(node) {
		if (!node) return unknown;
		if (!cache.has(node)) {
			cache.set(node, unknown);
			cache.set(node, resolve(node));
		}
		return cache.get(node);
	}

	function resolve(node) {
		if (ts.isStringLiteralLike(node)) return new Set([node.text]);
		if (ts.isIdentifier(node)) return values(localValue(checker, node));
		if (
			ts.isParenthesizedExpression(node) ||
			ts.isAssertionExpression(node) ||
			ts.isSatisfiesExpression(node) ||
			ts.isNonNullExpression(node)
		)
			return values(node.expression);
		if (ts.isConditionalExpression(node))
			return values(node.whenTrue).union(values(node.whenFalse));
		if (ts.isBinaryExpression(node)) {
			const op = node.operatorToken.getText();
			if (op === "+") return concatenate(values(node.left), values(node.right));
			if (["&&", "||", "??"].includes(op))
				return values(node.left).union(values(node.right));
		}
		if (ts.isTemplateExpression(node)) {
			let parts = new Set([node.head.text]);
			for (const span of node.templateSpans) {
				parts = concatenate(parts, values(span.expression));
				parts = concatenate(parts, new Set([span.literal.text]));
			}
			return parts;
		}
		if (
			ts.isPropertyAccessExpression(node) ||
			ts.isElementAccessExpression(node)
		) {
			const keys = ts.isPropertyAccessExpression(node)
				? [node.name.text]
				: values(node.argumentExpression);
			const result = new Set();
			for (const key of keys) {
				const { props, definite } = select(node.expression, key);
				if (!definite) result.add(undefined);
				for (const prop of props)
					for (const value of values(prop && initializer(prop)))
						result.add(value);
			}
			return result;
		}
		if (ts.isCallExpression(node) && isDefineConfig(checker, node.expression)) {
			// defineConfig wraps configs, never a verified logLevel string.
			const configs = values(node.arguments[0]);
			return new Set(
				[...configs].map((value) =>
					typeof value === "string" ? undefined : value,
				),
			);
		}
		if (ts.isObjectLiteralExpression(node) || ts.isFunctionLike(node))
			return new Set([node]);
		return unknown;
	}

	// Resolve only the requested key. A spread overrides an earlier property
	// only if every branch supplies it. Cache per key to handle shared spreads.
	function select(node, key) {
		const props = new Set();
		let definite = true;
		for (const obj of values(node)) {
			if (
				!obj ||
				!ts.isObjectLiteralExpression(obj) ||
				typeof key !== "string"
			) {
				props.add(undefined);
				definite = false;
				continue;
			}
			if (!selections.has(obj)) selections.set(obj, new Map());
			const matches = selections.get(obj);
			if (!matches.has(key)) {
				matches.set(key, { props: unknown, definite: false });
				matches.set(key, properties(obj, key));
			}
			const match = matches.get(key);
			for (const prop of match.props) props.add(prop);
			if (!match.definite) definite = false;
		}
		return { props, definite };
	}

	function properties(obj, key) {
		const props = new Set();
		for (const prop of obj.properties.toReversed()) {
			if (ts.isSpreadAssignment(prop)) {
				const spread = select(prop.expression, key);
				for (const p of spread.props) props.add(p);
				if (spread.definite) return { props, definite: true };
				continue;
			}
			const keys = ts.isComputedPropertyName(prop.name)
				? values(prop.name.expression)
				: new Set([prop.name.text]);
			if ([...keys].some((name) => typeof name !== "string"))
				props.add(undefined);
			if (!keys.has(key)) continue;
			props.add(prop);
			if (keys.size === 1) return { props, definite: true };
		}
		return { props, definite: false };
	}
	return { values, select };
}

export function checkViteLogLevel(filename, source, report) {
	const file = ts.createSourceFile(
		filename,
		source,
		ts.ScriptTarget.Latest,
		true,
	);
	const checker = localSymbols(file);
	const { values, select } = localOptions(checker);
	const astro = basename(filename).startsWith("astro.");
	const checked = new Set();

	function checkLevel(node) {
		const { props } = select(node, "logLevel");
		// A computed property or a spread can overwrite an earlier safe value.
		// An explicit logLevel after the spread takes precedence in select().
		if (node && props.has(undefined) && props.size === 1) {
			const { line } = file.getLineAndCharacterOfPosition(node.getStart());
			report(
				line + 1,
				'Cannot verify Vite logLevel. Set it to "info" or "warn" after dynamic options.',
			);
		}
		for (const prop of props) {
			if (!prop || checked.has(prop)) continue;
			checked.add(prop);
			const levels = values(initializer(prop));
			if (
				!props.has(undefined) &&
				[...levels].every((level) => level === "info" || level === "warn")
			)
				continue;
			const { line } = file.getLineAndCharacterOfPosition(prop.getStart());
			report(
				line + 1,
				levels.has("silent") || levels.has("error")
					? 'Keep Vite warnings visible. Remove logLevel or use "info" or "warn".'
					: 'Cannot verify Vite logLevel. Remove it or use "info" or "warn".',
			);
		}
	}

	// Follow only exported configs, never plugin options or nested hooks.
	function check(node) {
		for (const value of values(node)) {
			if (!value || typeof value === "string" || checked.has(value)) continue;
			checked.add(value);
			if (ts.isFunctionLike(value) && value.body) {
				if (ts.isBlock(value.body)) visitReturns(value.body, check);
				else check(value.body);
			} else if (astro) {
				for (const prop of select(value, "vite").props)
					if (prop) checkLevel(initializer(prop));
			} else checkLevel(value);
		}
	}

	for (const statement of file.statements) check(exportedConfig(statement));
}
