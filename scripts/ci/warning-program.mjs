import { posix } from "node:path";
import ts from "typescript";

// The compiler host only sees source text provided by the caller. Do not
// load a project's tsconfig, package exports, declarations or executable code.
const extensions = [
	".ts",
	".tsx",
	".js",
	".jsx",
	".mts",
	".mjs",
	".cts",
	".cjs",
];
const maxDepth = 12;
const maxFiles = 64;

// Only project source files are eligible for static import resolution.
// In particular, do not open ignored credentials, declarations or assets.
export function moduleFile(path) {
	return (
		extensions.includes(posix.extname(path)) &&
		!path.startsWith("/") &&
		!/[\\:\0]/.test(path) &&
		!/(?:^|\/)(?:node_modules|dist|public|assets|docs|tests?|fixtures|playwright-report|test-results|src\/content)(?:\/|$)/.test(
			path,
		) &&
		!/(?:^|\/)\.(?!github\/)/.test(path) &&
		!/\.(?:d|test|spec)\.[cm]?[jt]sx?$/.test(path)
	);
}

function* candidates(from, specifier) {
	if (/[\\?#\0]/.test(specifier)) return;
	let path;
	if (/^\.\.?\//.test(specifier))
		path = posix.join(posix.dirname(from), specifier);
	else if (/^@(?:components|constants|utils|i18n|layouts)?\//.test(specifier))
		path = posix.join("src", specifier.slice(1));
	else return;
	if (posix.isAbsolute(path) || path.startsWith("../")) return;
	const ext = posix.extname(path);
	if (!ext) {
		for (const suffix of extensions) yield path + suffix;
		for (const suffix of extensions) yield posix.join(path, `index${suffix}`);
	} else if (extensions.includes(ext)) {
		yield path;
		// A JS import in a TypeScript source may name its emitted file.
		if (ext.includes("j"))
			yield path.slice(0, -ext.length) + ext.replace("j", "t");
		if (ext === ".js") yield `${path.slice(0, -3)}.tsx`;
	}
}

export function createWarningProgram(filename, source, readSource) {
	const files = new Map();
	const depths = new Map();
	function add(name, text, depth) {
		const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
		files.set(name, file);
		depths.set(name, depth);
		return file;
	}
	const file = add(filename, source, 0);
	function resolve(from, specifier) {
		if (!readSource) return;
		for (const path of candidates(from, specifier)) {
			if (!moduleFile(path)) continue;
			if (!files.has(path)) {
				const text = readSource(path);
				if (typeof text !== "string") continue;
				const depth = depths.get(from) + 1;
				if (depth > maxDepth || files.size >= maxFiles)
					throw new RangeError(
						"Warning configuration import graph exceeds its limits.",
					);
				add(path, text, depth);
			}
			return { resolvedFileName: path, extension: posix.extname(path) };
		}
	}
	const options = {
		allowJs: true,
		noEmit: true,
		noLib: true,
		types: [],
		module: ts.ModuleKind.ESNext,
		moduleResolution: ts.ModuleResolutionKind.Bundler,
		moduleDetection: ts.ModuleDetectionKind.Force,
	};
	const program = ts.createProgram([filename], options, {
		getSourceFile: (name) => files.get(name),
		readFile: (name) => files.get(name)?.text,
		fileExists: (name) => files.has(name),
		directoryExists: () => false,
		getDefaultLibFileName: () => "",
		getCurrentDirectory: () => "/",
		getCanonicalFileName: (name) => name,
		useCaseSensitiveFileNames: () => true,
		getNewLine: () => "\n",
		writeFile() {},
		resolveModuleNameLiterals: (imports, _path, _ref, _opts, from) =>
			imports.map((item) => ({
				resolvedModule: resolve(from.fileName, item.text),
			})),
	});
	return {
		file,
		checker: program.getTypeChecker(),
		files: program.getSourceFiles(),
	};
}

export function declarationOf(checker, node) {
	let symbol = ts.isShorthandPropertyAssignment(node.parent)
		? checker.getShorthandAssignmentValueSymbol(node.parent)
		: checker.getSymbolAtLocation(node);
	if (symbol?.flags & ts.SymbolFlags.Alias) {
		const original = checker.getAliasedSymbol(symbol);
		if (original?.declarations?.length) symbol = original;
	}
	return symbol?.valueDeclaration ?? symbol?.declarations?.[0];
}
