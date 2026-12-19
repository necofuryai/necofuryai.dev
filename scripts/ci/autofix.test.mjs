import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { isSource, verifyChanges } from "./autofix.mjs";

test("autofix accepts project JS and TS sources with literal filenames", () => {
	for (const path of [
		"astro.config.mjs",
		"playwright.config.ts",
		"src/utils/hello world.ts",
		"src/pages/[slug].tsx",
		"src/i18n/日本語.js",
		"src/types/template.d.ts",
		"scripts/ci/tool.cjs",
		"tests/unit/example.test.mjs",
		"tests/button.jsx",
		"tests/example.cts",
		"tests/example.mts",
	]) {
		assert.ok(isSource(path), path);
	}
});

test("autofix skips content, generated files, hidden paths and ambiguous names", () => {
	for (const path of [
		"package.json",
		"pnpm-lock.yaml",
		"src/content/posts/hello.md",
		"src/content/posts/sample.ts",
		"src/data/playlists/playlist.json",
		"src/assets/example.js",
		"src/pages/index.astro",
		"src/components/Search.svelte",
		"src/.cache/output.js",
		".github/workflows/ci.yml",
		".claude/skills/example/script.js",
		"node_modules/package/index.js",
		"dist/output.js",
		"src/line\nbreak.ts",
		'src/quoted".ts',
		"src/back\\slash.ts",
		" leading-space.ts",
		"\uFEFFsrc/config.ts",
	]) {
		assert.equal(isSource(path), false, path);
	}
});

test("only unstaged edits to selected files may reach the action", () => {
	const file = "scripts/ci/autofix.mjs";
	const allowed = new Set([file]);
	verifyChanges([], allowed);
	verifyChanges([` M ${file}`], allowed);
	assert.throws(() => verifyChanges([` M ${file}`], new Set()), /Unexpected/);
	for (const extra of [
		" M src/config.ts",
		" M pnpm-lock.yaml",
		"?? output.json",
		`M  ${file}`,
		`MM ${file}`,
		` T ${file}`,
		` D ${file}`,
	]) {
		assert.throws(
			() => verifyChanges([` M ${file}`, extra], allowed),
			/Unexpected/,
			extra,
		);
	}
});

test("autofix never follows symlinks", {
	skip: process.platform === "win32",
}, (t) => {
	const dir = mkdtempSync(join(tmpdir(), "autofix-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const link = join(dir, "link.ts");
	symlinkSync("missing.ts", link);
	assert.throws(
		() => verifyChanges([` M ${link}`], new Set([link])),
		/regular source/,
	);
});

test("autofix runs separately from quality and only on same-repo human PRs", () => {
	const workflow = readFileSync(
		new URL("../../.github/workflows/autofix.yml", import.meta.url),
		"utf8",
	);
	assert.match(workflow, /^name: autofix\.ci$/m);
	assert.match(workflow, /^on:\s+pull_request:\s+branches:\s*\[\s*main\s*\]/m);
	assert.match(workflow, /^\s*contents:\s*read\s*$/m);
	assert.doesNotMatch(workflow, /pull_request_target|^\s*push:|:\s*write\b/m);
	assert.match(
		workflow,
		/pull_request\.head\.repo\.full_name == github\.repository/,
	);
	assert.match(workflow, /pull_request\.user\.type == 'User'/);
	assert.match(workflow, /github\.event\.sender\.type == 'User'/);
	for (const prefix of ["dependabot/", "data/refresh-playlists-"]) {
		assert.ok(workflow.includes(`!startsWith(github.head_ref, '${prefix}')`));
	}
	assert.match(
		workflow,
		/ref: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/,
	);
	assert.match(workflow, /persist-credentials: false/);
	assert.match(workflow, /pnpm install --frozen-lockfile --ignore-scripts/);
	assert.match(
		workflow,
		/if: steps\.format\.outputs\.changed == 'true'\s+uses: autofix-ci\/action@[a-f0-9]{40}(?=\s|$)/,
	);
	assert.match(workflow, /fail-fast: false/);
});
