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
import { suppressionLines } from "./check-suppressions.mjs";

test("rejects TypeScript suppressions and allows enabling type checks", () => {
	const source = [
		"// @ts-check",
		"// @ts-nocheck",
		"/// @TS-NOCHECK: file",
		"// @ts-ignore: reason",
		"///@ts-expect-error TS2322",
		"/* @ts-ignore */",
		"/** @ts-expect-error: invalid argument */",
		"/*",
		" * @ts-expect-error */",
		"export const n = 1;",
	].join("\r\n");
	for (const ext of ["ts", "js", "mts", "cts", "mjs", "cjs", "tsx", "jsx"]) {
		assert.deepEqual(
			suppressionLines(`source.${ext}`, source),
			[2, 3, 4, 5, 6, 7, 9],
			ext,
		);
	}
});

test("distinguishes TypeScript comments from examples in test code", () => {
	const source = [
		"// @ts-check",
		"// A test for @ts-ignore and @ts-expect-error",
		'const example = "// @ts-nocheck";',
		"const block = '/* @ts-ignore */';",
		"const template = `",
		"// @ts-expect-error: fixture",
		"/* @ts-ignore */",
		"`;",
		'const jsx = <p title="// @ts-ignore">@ts-expect-error</p>;',
		"const value = /* @ts-expect-error */ example;",
	].join("\n");
	assert.deepEqual(suppressionLines("example.test.tsx", source), [10]);
});

test("handles TypeScript directive prefixes and Unicode line breaks", () => {
	assert.deepEqual(suppressionLines("main.ts", "// @TS-NOCHECK"), [1]);
	assert.deepEqual(
		suppressionLines(
			"main.ts",
			"// @ts-ignore（理由）\u2028/*\u2029 * @ts-expect-error */",
		),
		[1, 3],
	);
	assert.deepEqual(suppressionLines("main.js", "// @ts-check"), []);
});

test("checks TypeScript inside Astro and Svelte components", () => {
	const script = [
		'<script lang="ts">',
		'const text = "// @ts-ignore";',
		"// @ts-expect-error: argument",
		"run(text);",
		"</script>",
	].join("\n");
	assert.deepEqual(suppressionLines("Panel.svelte", script), [3]);
	assert.deepEqual(
		suppressionLines("Panel.svelte", "<!-- @ts-ignore -->\n<p>{value}</p>"),
		[1],
	);
	const astro = `---\n// @ts-nocheck\n---\n${script}`;
	assert.deepEqual(suppressionLines("Card.astro", astro), [2, 6]);
});

test("does not mistake non-script comments for TypeScript directives", () => {
	for (const [file, source] of [
		["site.css", "/* @ts-ignore */"],
		["panel.svelte", "<style>/* @ts-ignore */</style>"],
		["config.jsonc", "// @ts-nocheck\n{}"],
		["workflow.yml", "# @ts-expect-error"],
	]) {
		assert.deepEqual(suppressionLines(file, source), [], file);
	}
});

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

test("detects ShellCheck disable keys, including multiple settings and codes", () => {
	const source = [
		"#!/bin/bash",
		"# shellcheck shell=bash",
		"# shellcheck enable=all",
		"# shellcheck disable=SC2016",
		"echo ok",
		"if true; then",
		"  #shellcheck disable=SC2086,SC2046",
		"  echo ok",
		"fi",
		"# shellcheck shell=bash disable=all # reason",
		"echo ok",
		"# shellcheck disable='2000-2100'",
		"echo ok",
		"# shellcheck source='path disable=all' # disable=SC2016",
		"echo ok",
		"# Example: # shellcheck disable=SC2086",
		"# shellcheck shell='bash'disable=SC2086",
		"echo ok",
		"# shellcheck source=example's.sh disable=SC2086",
		"echo ok",
	].join("\r\n");
	for (const file of ["script.sh", "script.bash"]) {
		assert.deepEqual(
			suppressionLines(file, source),
			[4, 7, 10, 12, 17, 19],
			file,
		);
	}
});

test("distinguishes shell comments from quoted text and heredocs in run steps", () => {
	const source = [
		"# shellcheck disable=all",
		"jobs:",
		"  check:",
		"    runs-on: ubuntu-latest",
		"    env:",
		"      EXAMPLE: |",
		"        # shellcheck disable=all",
		"    steps:",
		"      - run: |-",
		`          echo \${{ '}}' }}`,
		"          echo '# shellcheck disable=SC2016'",
		'          echo "example',
		"          # shellcheck disable=SC2016",
		'          "',
		"          cat <<'END' <<-DATA",
		"          # shellcheck disable=all",
		"          END",
		"          \t# shellcheck disable=SC2086",
		"          \tDATA",
		"          # shellcheck disable=SC2016",
		"          echo ok",
		'      - run: "#shellcheck disable=all\\necho ok"',
		"        shell: sh",
		"      - run: >- # folded",
		"          echo '例 # shellcheck disable=all'",
		"",
		"          # shellcheck disable=SC2086",
		"",
		"          echo ok",
	].join("\r\n");
	for (const ext of ["yml", "yaml"]) {
		const workflow = `.github/workflows/check.${ext}`;
		assert.deepEqual(suppressionLines(workflow, source), [20, 22, 27]);
		assert.deepEqual(suppressionLines(`tests/fixture.${ext}`, source), []);
	}
});

test("uses workflow, job and step shell settings and ignores non-shell steps", () => {
	const source = [
		"defaults: { run: { shell: python } }",
		"jobs:",
		"  python:",
		"    runs-on: ubuntu-latest",
		"    steps:",
		"      - run: |",
		"          # shellcheck disable=all",
		"          print('ok')",
		"      - shell: /bin/bash --noprofile {0}",
		"        run: |",
		"          # shellcheck disable=SC2016",
		"          echo ok",
		"  shell:",
		"    runs-on: ubuntu-latest",
		"    defaults: { run: { shell: sh } }",
		"    steps:",
		"      - run: |",
		"          # shellcheck disable=all",
		"          echo ok",
		"      - shell: pwsh",
		"        run: |",
		"          # shellcheck disable=all",
		"          Write-Host ok",
	].join("\n");
	assert.deepEqual(
		suppressionLines(".github/workflows/test.yml", source),
		[11, 18],
	);
});

test("checks reused scripts when a Windows job explicitly selects Bash", () => {
	const source = [
		"jobs:",
		"  check:",
		"    runs-on: { labels: [self-hosted, Windows] }",
		"    steps:",
		"      - run: |",
		"          # shellcheck disable=all",
		"          Write-Host ok",
		"      - run: &script |",
		"          # shellcheck disable=SC2086",
		"          echo ok",
		"      - run: *script",
		"        shell: bash",
	].join("\n");
	assert.deepEqual(
		suppressionLines(".github/workflows/windows.yml", source),
		[9],
	);
});

test("the CI command ignores articles, docs and test strings but rejects real test comments", (t) => {
	const cwd = mkdtempSync(join(tmpdir(), "suppression-comments-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	const cli = fileURLToPath(new URL("check-suppressions.mjs", import.meta.url));
	const check = () =>
		spawnSync(process.execPath, [cli], { cwd, encoding: "utf8" });
	execFileSync("git", ["init", "--quiet"], { cwd });
	for (const dir of ["docs", "src/content/posts", "tests"]) {
		mkdirSync(join(cwd, dir), { recursive: true });
	}
	const comment = "// biome-ignore lint: example";
	const svelte = "<!-- svelte-ignore a11y_missing_attribute -->";
	const tsComments = ["// @ts-ignore", "// @ts-expect-error", "// @ts-nocheck"];
	const shell = "# shellcheck disable=SC2016";
	const example = [
		"```svelte",
		comment,
		svelte,
		...tsComments,
		shell,
		"```",
	].join("\n");
	for (const path of [
		"README.md",
		"docs/example.md",
		"docs/example.ts",
		"docs/example.sh",
		"src/content/posts/post.md",
		"src/content/posts/example.mdx",
	]) {
		writeFileSync(join(cwd, path), example);
	}
	const path = join(cwd, "tests", "sample.test.mjs");
	const fixture = `const source = \`\n${comment}\n${svelte}\n// svelte-ignore non_reactive_update\n\`;\n`;
	writeFileSync(path, fixture);
	const tsPath = join(cwd, "tests", "types.test.ts");
	const tsFixture = `// @ts-check\nconst sample = \`\n${tsComments.join("\n")}\n${shell}\n\`;\n`;
	writeFileSync(tsPath, tsFixture);
	execFileSync("git", ["add", "."], { cwd });
	const clean = check();
	assert.equal(clean.status, 0, clean.stderr);
	mkdirSync(join(cwd, ".github/workflows"), { recursive: true });
	const workflow = join(cwd, ".github/workflows/lint.yml");
	const step =
		"jobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - run: |\n";
	const heredoc = `          cat <<'END'\n          ${shell}\n          END\n`;
	writeFileSync(workflow, step + heredoc);
	const literal = check();
	assert.equal(literal.status, 0, literal.stderr);
	writeFileSync(
		workflow,
		`${step}${heredoc}          ${shell}\n          echo ok\n`,
	);
	writeFileSync(join(cwd, "check.sh"), `${shell}\necho ok\n`);
	const shellOnly = check();
	assert.equal(shellOnly.status, 1, shellOnly.stderr);
	assert.match(shellOnly.stderr, /lint\.yml.*:9:.*ShellCheck/);
	assert.match(shellOnly.stderr, /check\.sh.*:1:.*ShellCheck/);
	assert.equal(shellOnly.stderr.trim().split("\n").length, 2);
	writeFileSync(workflow, step + heredoc);
	writeFileSync(join(cwd, "check.sh"), `echo '${shell}'\n`);
	for (const directive of tsComments) {
		writeFileSync(tsPath, `${directive}\n${tsFixture}`);
		const rejected = check();
		assert.equal(rejected.status, 1, directive);
		assert.match(rejected.stderr, /types\.test\.ts.*:1:/);
		assert.equal(rejected.stderr.trim().split("\n").length, 1);
	}
	writeFileSync(tsPath, tsFixture);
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
	assert.match(workflow, /^ +run: node scripts\/ci\/check-suppressions\.mjs$/m);
	assert.match(
		workflow,
		/--before pnpm\n +pnpm exec biome ci \. .*--error-on-warnings\b/m,
	);
	assert.doesNotMatch(workflow, /continue-on-error:\s*true/);
});
