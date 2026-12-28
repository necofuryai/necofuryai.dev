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

export function checkViteLogLevel(filename, source, report) {
	const file = ts.createSourceFile(
		filename,
		source,
		ts.ScriptTarget.Latest,
		true,
	);
	const checker = localSymbols(file);
	const path = basename(filename).startsWith("astro.")
		? ["vite", "logLevel"]
		: ["logLevel"];
	const reported = new Set();

	// Only follow the exported config path. Plugins, integrations and hooks may
	// have unrelated options with the same names. Cache per property so shared
	// branches are checked once. Return true for a definite override in a spread.
	function check(node, index, property, seen = new Map()) {
		if (!node) return false;
		if (seen.has(node)) return seen.get(node);
		seen.set(node, false);
		const visit = (value) => check(value, index, property, seen);
		let found = false;
		if (ts.isIdentifier(node)) {
			found = visit(localValue(checker, node));
		} else if (
			ts.isParenthesizedExpression(node) ||
			ts.isAssertionExpression(node) ||
			ts.isSatisfiesExpression(node) ||
			ts.isNonNullExpression(node)
		) {
			found = visit(node.expression);
		} else if (ts.isConditionalExpression(node)) {
			const left = visit(node.whenTrue);
			const right = visit(node.whenFalse);
			found = left && right;
		} else if (
			ts.isBinaryExpression(node) &&
			["&&", "||", "??"].includes(node.operatorToken.getText())
		) {
			visit(node.left);
			visit(node.right);
		} else if (
			ts.isCallExpression(node) &&
			isDefineConfig(checker, node.expression)
		) {
			found = visit(node.arguments[0]);
		} else if (index === 0 && ts.isFunctionLike(node) && node.body) {
			if (ts.isBlock(node.body)) visitReturns(node.body, visit);
			else visit(node.body);
		} else if (index < path.length && ts.isObjectLiteralExpression(node)) {
			// A later explicit option overrides earlier properties and spreads.
			for (const prop of node.properties.toReversed()) {
				if (ts.isSpreadAssignment(prop)) {
					found = visit(prop.expression);
					if (found) break;
					continue;
				}
				let key = prop.name;
				if (ts.isComputedPropertyName(key)) {
					key = key.expression;
					if (ts.isIdentifier(key)) key = localValue(checker, key);
					if (!key || !ts.isStringLiteralLike(key)) continue;
				}
				if (key.text !== path[index]) continue;
				found = true;
				check(
					ts.isShorthandPropertyAssignment(prop) ? prop.name : prop.initializer,
					index + 1,
					prop,
				);
				break;
			}
		} else if (
			index === path.length &&
			ts.isStringLiteralLike(node) &&
			["silent", "error"].includes(node.text) &&
			!reported.has(property)
		) {
			reported.add(property);
			const { line } = file.getLineAndCharacterOfPosition(property.getStart());
			report(
				line + 1,
				'Keep Vite warnings visible. Remove logLevel or use "info" or "warn".',
			);
		}
		seen.set(node, found);
		return found;
	}

	for (const statement of file.statements) check(exportedConfig(statement), 0);
}
