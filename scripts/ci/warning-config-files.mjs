import { lstatSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

// Reuse Astro's YAML parser. Keep scalar positions for both CI checks.
const fromAstro = createRequire(import.meta.resolve("astro/package.json"));
const fromYaml = createRequire(
	fromAstro.resolve("@astrojs/internal-helpers/yaml"),
);
const { isAlias, isMap, isSeq, LineCounter, parseDocument, Parser, Scalar } =
	fromYaml("yaml");

export { isSeq, Parser as YamlParser, Scalar };

export function parseConfig(source) {
	const counter = new LineCounter();
	const doc = parseDocument(source, { lineCounter: counter });
	if (doc.errors.length) throw doc.errors[0];
	// Resolve only the paths being inspected, without expanding the whole tree.
	function get(node, ...keys) {
		let value = isAlias(node) ? node.resolve(doc) : node;
		for (const key of keys) {
			if (!isMap(value)) return;
			value = get(value.get(key, true));
		}
		return value;
	}
	function entries(node) {
		if (!isMap(node)) return [];
		return node.items.map(({ key, value }) => [get(key)?.value, get(value)]);
	}
	const line = (node) => counter.linePos(node.range[0]).line;
	return { root: doc.contents, get, entries, line, source, counter };
}

// Re-read the actual inputs at the point of use. Git cannot enumerate
// ignored or newly generated configs reliably. Never accept arbitrary paths.
export const inputs = {
	actionlint: [".github/actionlint.yaml", ".github/actionlint.yml"],
	pnpm: ["package.json", "pnpm-workspace.yaml"],
	pagefind: ["pagefind.json", "pagefind.yml", "pagefind.yaml", "pagefind.toml"],
	astro: ["astro", "vite"].flatMap((name) =>
		["js", "mjs", "cjs", "ts", "mts", "cts"].map(
			(ext) => `${name}.config.${ext}`,
		),
	),
};

export function* configSources(tool) {
	const files = new Set(tool ? inputs[tool] : Object.values(inputs).flat());
	for (const file of files) {
		if (
			file.startsWith(".github/") &&
			lstatSync(".github", { throwIfNoEntry: false })?.isSymbolicLink()
		)
			throw new Error(
				"Cannot inspect actionlint configuration through a symlink.",
			);
		const stat = lstatSync(file, { throwIfNoEntry: false });
		if (!stat) continue;
		if (!stat.isFile())
			throw new Error(`Expected a regular configuration file at ${file}.`);
		yield [file, readFileSync(file, "utf8").replace(/^\uFEFF/, "")];
	}
}

export function checkToolConfig(file, source, report) {
	if (file === "pagefind.toml") {
		if (fromAstro("smol-toml").parse(source).silent === true)
			report(
				1,
				"Use quiet instead of silent to keep Pagefind warnings visible.",
			);
		return;
	}
	const { root, get, entries, line } = parseConfig(source);
	if (inputs.actionlint.includes(file)) {
		for (const [, settings] of entries(get(root, "paths"))) {
			const ignore = get(settings, "ignore");
			if (ignore?.items?.length)
				report(
					line(ignore),
					"Remove actionlint paths.*.ignore and fix the workflow.",
				);
		}
	} else if (inputs.pagefind.includes(file)) {
		const silent = get(root, "silent");
		if (/^true$/i.test(silent?.value))
			report(
				line(silent),
				"Use quiet instead of silent to keep Pagefind warnings visible.",
			);
	}
}
