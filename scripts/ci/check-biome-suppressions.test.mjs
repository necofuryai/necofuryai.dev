import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { suppressionLines } from "./check-biome-suppressions.mjs";

test("detects line, file and range suppressions in JS and TS comments", () => {
	const source = [
		"// biome-ignore-all lint: file",
		"// biome-ignore-start lint/suspicious/noDebugger: range",
		"debugger; // biome-ignore lint: trailing",
		"// biome-ignore-end lint/suspicious/noDebugger: end",
		"const x = /* biome-ignore format: layout */ [1];",
		"/**",
		" * biome-ignore assist/source/organizeImports: order",
		" */",
		"export { x };",
	].join("\r\n");
	for (const ext of ["js", "ts", "mjs", "cjs", "mts", "cts"]) {
		assert.deepEqual(
			suppressionLines(`source.${ext}`, source),
			[1, 2, 3, 4, 5, 7],
			ext,
		);
	}
});

test("distinguishes strings and template text from comments in expressions", () => {
	const source = `const example = "// biome-ignore lint: sample";
const block = '/* biome-ignore format: sample */';
const pattern = /[//]biome-ignore/;
const fixture = \`<script>
// biome-ignore-all lint: example
</script>
<!-- biome-ignore format: example -->
\${show(/* biome-ignore lint: real */ value)}\`;
// Explain biome-ignore in a test.
const element = <p title="// biome-ignore lint: text">{/* biome-ignore lint: actual */}</p>;`;
	assert.deepEqual(suppressionLines("example.test.tsx", source), [8, 10]);
});

test("finds Astro comments in frontmatter, markup, expressions, inline scripts and styles", () => {
	const source = [
		"---",
		"// biome-ignore lint/suspicious/noImplicitAnyLet: reason",
		'const sample = "<!-- biome-ignore lint: example -->";',
		"---",
		"<!-- biome-ignore lint: element -->",
		"<div>{/* biome-ignore lint: expression */}</div>",
		"<script is:raw is:inline>",
		"// biome-ignore lint/correctness/noUnusedVariables: inline",
		'const str = "// biome-ignore lint: text";',
		"</script>",
		"<style>/* biome-ignore format: CSS */ .a { color: red; }</style>",
		'<script type="text/plain">// biome-ignore lint: example\n</script>',
	].join("\n");
	assert.deepEqual(suppressionLines("Card.astro", source), [2, 5, 6, 8, 11]);
});

test("distinguishes Svelte component comments from literal attributes and script strings", () => {
	const source = [
		'<script lang="ts">',
		'const text = "/* biome-ignore format: example */";',
		"// biome-ignore lint: code",
		"let active = false;",
		"</script>",
		"{#if active}",
		"<!--",
		"  biome-ignore lint/a11y/noStaticElementInteractions: reason",
		"-->",
		'<div title="<!-- biome-ignore lint: sample -->">{text}</div>',
		"{/if}",
		"<style>/* biome-ignore format: layout */ div { color: red; }</style>",
	].join("\n");
	assert.deepEqual(suppressionLines("Panel.svelte", source), [3, 8, 12]);
});

test("rejects Svelte suppressions in markup and both script contexts", () => {
	const source = [
		'<script module lang="ts">',
		"/* svelte-ignore state_referenced_locally */",
		"const label = 'svelte-ignore';",
		"</script>",
		'<script lang="ts">',
		"// svelte-ignore non_reactive_update",
		"let trigger: HTMLButtonElement;",
		"</script>",
		"<!--",
		"  svelte-ignore a11y_autofocus, class_directive_deprecated (reason)",
		"-->",
		"<button bind:this={trigger} autofocus>{label}</button>",
		"<!-- svelte-ignore css_unused_selector -->",
		"<style>.unused { color: red; }</style>",
	].join("\r\n");
	assert.deepEqual(suppressionLines("Panel.svelte", source), [2, 6, 10, 13]);
});

test("checks Svelte modules without flagging strings or explanatory comments", () => {
	const source = [
		'const example = "// svelte-ignore non_reactive_update";',
		"// Explain svelte-ignore in the docs.",
		"/* Example:",
		"   svelte-ignore state_referenced_locally",
		"*/",
		"// svelte-ignore-example is not a directive",
		"// svelte-ignore state_referenced_locally",
		"export const initial = value;",
	].join("\n");
	for (const ext of ["js", "ts"]) {
		assert.deepEqual(suppressionLines(`state.svelte.${ext}`, source), [7]);
	}
});

test("ignores CSS and JSONC strings without skipping adjacent block comments", () => {
	assert.deepEqual(
		suppressionLines(
			"main.css",
			'.a { content: "/* biome-ignore lint: string */"; }\n/* biome-ignore format: block */',
		),
		[2],
	);
	assert.deepEqual(
		suppressionLines(
			"wrangler.jsonc",
			'{ "example": "// biome-ignore lint: sample"\n/* biome-ignore format: block */ }',
		),
		[2],
	);
});

test("HTML and nested Svelte scripts distinguish code from plain text", () => {
	const scripts = [
		'<script type="text/plain">// biome-ignore lint: example\n</script>',
		'<script type="module">// biome-ignore lint: actual\n</script>',
	].join("\n");
	assert.deepEqual(
		suppressionLines("Meta.svelte", `<svelte:head>${scripts}</svelte:head>`),
		[3],
	);
	const html = [
		'<pre>{ "sample": "value" }</pre>',
		"<textarea><!-- biome-ignore lint: example --></textarea>",
		"<!-- biome-ignore format: markup -->",
		scripts,
	].join("\n");
	assert.deepEqual(suppressionLines("sample.html", html), [3, 6]);
});

test("YAML workflow strings are not YAML comments", () => {
	const source = [
		"# biome-ignore-all format: layout",
		'name: "# biome-ignore lint: quoted"',
		"run: |",
		"  # biome-ignore lint: script text",
		"  echo ok",
		"env: {} # biome-ignore lint: trailing",
	].join("\n");
	assert.deepEqual(suppressionLines("workflow.yml", source), [1, 6]);
});

test("the CI command ignores articles, docs and test strings but rejects real test comments", (t) => {
	const cwd = mkdtempSync(join(tmpdir(), "biome-comments-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	const cli = fileURLToPath(
		new URL("check-biome-suppressions.mjs", import.meta.url),
	);
	const check = () =>
		spawnSync(process.execPath, [cli], { cwd, encoding: "utf8" });
	execFileSync("git", ["init", "--quiet"], { cwd });
	for (const dir of ["docs", "src/content/posts", "tests"]) {
		mkdirSync(join(cwd, dir), { recursive: true });
	}
	const comment = "// biome-ignore lint: example";
	const svelte = "<!-- svelte-ignore a11y_missing_attribute -->";
	const example = ["```svelte", comment, svelte, "```"].join("\n");
	for (const path of [
		"README.md",
		"docs/example.md",
		"docs/example.ts",
		"src/content/posts/post.md",
	]) {
		writeFileSync(join(cwd, path), example);
	}
	const path = join(cwd, "tests", "sample.test.mjs");
	const fixture = `const source = \`\n${comment}\n${svelte}\n// svelte-ignore non_reactive_update\n\`;\n`;
	writeFileSync(path, fixture);
	execFileSync("git", ["add", "."], { cwd });
	const clean = check();
	assert.equal(clean.status, 0, clean.stderr);
	writeFileSync(
		join(cwd, "src", "Image.svelte"),
		`${svelte}\n<img src="a.png" />`,
	);
	const svelteOnly = check();
	assert.equal(svelteOnly.status, 1, svelteOnly.stderr);
	assert.match(svelteOnly.stderr, /Image\.svelte.*:1:/);
	assert.doesNotMatch(svelteOnly.stderr, /\.md|sample\.test\.mjs/);

	writeFileSync(path, `${fixture}${comment}\n`);
	const rejected = check();
	assert.equal(rejected.status, 1, rejected.stderr);
	assert.match(rejected.stderr, /sample\.test\.mjs.*:6:/);
	assert.match(rejected.stderr, /Image\.svelte.*:1:/);
	assert.doesNotMatch(rejected.stderr, /\.md|:[234]:/);
});

test("quality rejects suppression comments and still fails on Biome warnings", () => {
	const workflow = readFileSync(
		new URL("../../.github/workflows/biome.yml", import.meta.url),
		"utf8",
	);
	assert.match(workflow, /^ {2}quality:$/m);
	assert.match(
		workflow,
		/^ +run: node scripts\/ci\/check-biome-suppressions\.mjs$/m,
	);
	assert.match(
		workflow,
		/^ +run: pnpm exec biome ci \. .*--error-on-warnings\b/m,
	);
	assert.doesNotMatch(workflow, /continue-on-error:\s*true/);
});
