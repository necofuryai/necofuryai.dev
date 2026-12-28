import { posix } from "node:path";
import ts from "typescript";
import { githubEnvIssues } from "./github-env.mjs";
import { unknownWord } from "./warning-policy.mjs";

export const githubEnv = `${unknownWord}GITHUB_ENV`;
const maxLength = 32768;

// Only decode a JavaScript module at an actual import or worker entry point.
// No loader, network request or filesystem lookup is involved.
export function javascriptDataURL(value) {
	if (typeof value !== "string") return;
	const meta = /^data:(?:text|application)\/javascript(?:;[^,]*)?,/i.exec(
		value,
	)?.[0];
	if (!meta) return;
	if (value.length > maxLength) throw new RangeError();
	try {
		const data = decodeURIComponent(value.slice(meta.length).split("#", 1)[0]);
		return /;base64,$/i.test(meta)
			? Buffer.from(data, "base64").toString("utf8")
			: data;
	} catch {
		// Malformed URL escapes cannot identify a literal program.
		return;
	}
}

// A write in one arm cannot affect a launch in its sibling. Keep the two
// possibilities after the join, until a later unconditional write replaces both.
function guards(node, binding) {
	const result = new Map();
	function branch(owner, condition, positive) {
		const negated =
			ts.isPrefixUnaryExpression(condition) &&
			condition.operator === ts.SyntaxKind.ExclamationToken;
		const name = negated ? condition.operand : condition;
		const key = ts.isIdentifier(name) && binding(name);
		result.set(key || owner, negated ? !positive : positive);
	}
	for (
		let arm = node;
		arm.parent && !ts.isFunctionLike(arm.parent);
		arm = arm.parent
	) {
		const owner = arm.parent;
		if (ts.isIfStatement(owner) && arm !== owner.expression)
			branch(owner, owner.expression, arm === owner.thenStatement);
		if (ts.isConditionalExpression(owner) && arm !== owner.condition)
			branch(owner, owner.condition, arm === owner.whenTrue);
		if (
			ts.isBinaryExpression(owner) &&
			arm === owner.right &&
			["&&", "||"].includes(owner.operatorToken.getText())
		)
			branch(owner, owner.left, owner.operatorToken.getText() === "&&");
		if (ts.isCaseOrDefaultClause(owner)) {
			// Fallthrough may make more than one clause reachable.
			const clauses = owner.parent.clauses;
			if (
				clauses.length > 64 ||
				!clauses
					.slice(0, -1)
					.every(
						(clause) =>
							clause.statements.length &&
							ts.isBreakStatement(clause.statements.at(-1)),
					)
			)
				continue;
			for (const clause of clauses) {
				if (ts.isDefaultClause(clause)) continue;
				result.set(clause, owner === clause);
				if (owner === clause) break;
			}
		}
		if (result.size > 64) throw new RangeError();
	}
	return result;
}

function variants(writes, initial = new Map()) {
	let paths = [{ when: initial, chunks: [] }];
	for (const write of writes) {
		const next = [];
		for (const path of paths) {
			let when = path.when;
			if (
				[...write.when].some(
					([key, branch]) => when.has(key) && when.get(key) !== branch,
				)
			) {
				next.push(path);
				continue;
			}
			for (const [condition, branch] of write.when) {
				if (when.has(condition)) continue;
				next.push({ ...path, when: new Map(when).set(condition, !branch) });
				when = new Map(when).set(condition, branch);
			}
			if (write.optional) next.push({ ...path, when });
			for (const source of write.sources) {
				const chunks = write.append ? path.chunks.slice() : [];
				chunks.push({ source, issue: write.issue });
				next.push({ when, chunks });
			}
		}
		if (next.length > 64) throw new RangeError();
		paths = next;
	}
	return paths.map(({ chunks }) => {
		if (
			chunks.reduce((size, chunk) => size + chunk.source.length, 0) > maxLength
		)
			throw new RangeError();
		const source = chunks.map((chunk) => chunk.source).join("");
		return { chunks, source };
	});
}

function key(path) {
	if (path === githubEnv) return path;
	if (typeof path === "string" && path && !path.includes(unknownWord))
		return posix.normalize(path.replace(/^file:(?:\/\/)?/, ""));
}

// In-memory writes are local to one source and function. Do not open the
// destination, or treat an unexecuted example file as an executable script.
export function generatedFiles(binding) {
	const scopes = new Map();
	function files(node) {
		const scope =
			ts.findAncestor(node, ts.isFunctionLike) ?? node.getSourceFile();
		if (!scopes.has(scope)) scopes.set(scope, new Map());
		return scopes.get(scope);
	}

	function write(node, paths, sources, append, issue, conditional) {
		const scope = files(node);
		const when = guards(node, binding);
		const optional = conditional || paths.length > 1;
		for (const path of new Set(paths.map(key))) {
			if (!path) continue;
			if (!scope.has(path) || (!append && !when.size && !optional))
				scope.set(path, []);
			const writes = scope.get(path);
			if (writes.length >= 256) throw new RangeError();
			writes.push({ when, sources, append, issue, optional });
		}
	}

	function read(node, path, directories = ["."]) {
		const name = key(path);
		const sources = new Set();
		if (!name) return sources;
		const scope = files(node);
		const targets =
			posix.isAbsolute(name) || path.startsWith("file:")
				? [name]
				: directories
						.map(key)
						.filter(Boolean)
						.map((dir) => posix.join(dir, name));
		for (const target of targets) {
			const writes = scope.get(target);
			if (!writes) continue;
			for (const { source } of variants(writes, guards(node, binding))) {
				sources.add(source);
				if (sources.size > 64) throw new RangeError();
			}
		}
		return sources;
	}

	function checkEnvironment() {
		for (const scope of scopes.values()) {
			const writes = scope.get(githubEnv);
			if (!writes) continue;
			for (const { chunks, source } of variants(writes)) {
				const owners = [];
				let line = 1;
				for (const chunk of chunks) {
					for (const char of chunk.source) {
						owners[line] ??= chunk.issue;
						if (char === "\n") line++;
					}
				}
				for (const issue of githubEnvIssues(source))
					owners[issue.line](issue.message);
			}
		}
	}

	return { write, read, checkEnvironment };
}
