import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { isSource, selectSources, verifyChanges } from "./autofix.mjs";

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
		"src/components/navbar/Search.svelte",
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

// Use a different merge base to model main moving after the PR branched.
function sources({
	dependabot = true,
	changes = ["package.json", "pnpm-lock.yaml"],
	before = "2.6.10",
	after = "2.6.11",
} = {}) {
	const base = "a".repeat(40);
	const mergeBase = "b".repeat(40);
	const paths = (files) => `${files.join("\0")}\0`;
	return selectSources(base, dependabot, (command, ...args) => {
		switch (command) {
			case "merge-base":
				assert.deepEqual(args, [base, "HEAD"]);
				return `${mergeBase}\n`;
			case "diff":
				assert.ok(args.includes("-z"));
				assert.ok(args.includes("--no-renames"));
				assert.equal(args.includes("--diff-filter=AM"), !dependabot);
				assert.deepEqual(args.slice(-3), [mergeBase, "HEAD", "--"]);
				return paths(changes);
			case "show": {
				const [spec] = args;
				assert.ok(
					spec === `${mergeBase}:package.json` || spec === "HEAD:package.json",
				);
				const version = spec === "HEAD:package.json" ? after : before;
				return JSON.stringify({
					devDependencies: { "@biomejs/biome": version ?? undefined },
					dependencies: {
						other: spec === "HEAD:package.json" ? "1.1.0" : "1.0.0",
					},
				});
			}
			case "ls-files":
				assert.deepEqual(args, ["-z"]);
				return paths([
					"src/types/config.ts",
					"scripts/ci/tool.mjs",
					"tests/a b.js",
					"src/assets/file.ts",
					"src/content/example.ts",
					"src/data/playlists/list.js",
					".github/example.js",
					"package.json",
					"pnpm-lock.yaml",
				]);
			default:
				assert.fail(`Unexpected git command: ${command}`);
		}
	});
}

test("a grouped Dependabot Biome upgrade also formats unchanged tracked sources", () => {
	const expected = [
		"src/types/config.ts",
		"scripts/ci/tool.mjs",
		"tests/a b.js",
	];
	assert.deepEqual(sources(), expected);
	assert.deepEqual(sources({ before: "2.6.9", after: "2.6.10" }), expected);
});

test("Dependabot must upgrade the existing Biome pin and only change manifests", () => {
	for (const options of [
		{ after: "2.6.10" },
		{ after: "2.6.9" },
		{ after: "^2.6.11" },
		{ after: null },
		{ before: null },
		{ changes: ["pnpm-lock.yaml"] },
		{ changes: ["package.json", "src/types/config.ts"] },
		{ changes: ["package.json", "pnpm-lock.yaml", "biome.json"] },
	]) {
		assert.deepEqual(sources(options), [], JSON.stringify(options));
	}
});

test("human Biome upgrades still only format added or modified sources", () => {
	assert.deepEqual(sources({ dependabot: false }), []);
	assert.deepEqual(
		sources({
			dependabot: false,
			changes: ["package.json", "src/changed.ts", "src/content/post.ts"],
		}),
		["src/changed.ts"],
	);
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

test("autofix accepts same-repo human and Dependabot events but not its own pushes", () => {
	const workflow = readFileSync(
		new URL("../../.github/workflows/autofix.yml", import.meta.url),
		"utf8",
	);
	assert.match(workflow, /^name: autofix\.ci$/m);
	assert.match(workflow, /^on:\s+pull_request:\s+branches:\s*\[\s*main\s*\]/m);
	assert.match(workflow, /^\s*- 'package\.json'$/m);
	assert.match(workflow, /^\s*contents:\s*read\s*$/m);
	assert.doesNotMatch(workflow, /pull_request_target|^\s*push:|:\s*write\b/m);
	assert.match(
		workflow,
		/pull_request\.head\.repo\.full_name == github\.repository/,
	);
	assert.match(workflow, /pull_request\.user\.type == 'User'/);
	assert.match(workflow, /github\.event\.sender\.type == 'User'/);
	assert.match(
		workflow,
		/pull_request\.user\.login == 'dependabot\[bot\]' &&\s+github\.event\.sender\.login == 'dependabot\[bot\]' &&\s+startsWith\(github\.head_ref, 'dependabot\/npm_and_yarn\/'\)/,
	);
	assert.match(
		workflow,
		/DEPENDABOT: \$\{\{ github\.event\.pull_request\.user\.login == 'dependabot\[bot\]' \}\}/,
	);
	for (const prefix of ["dependabot/", "data/refresh-playlists-"]) {
		assert.ok(workflow.includes(`!startsWith(github.head_ref, '${prefix}')`));
	}
	assert.match(
		workflow,
		/ref: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/,
	);
	assert.match(workflow, /persist-credentials: false/);
	assert.match(workflow, /run: node scripts\/ci\/autofix\.mjs --check/);
	assert.match(
		workflow,
		/if: steps\.select\.outputs\.has_sources == 'true'\s+run: pnpm install/,
	);
	assert.match(workflow, /pnpm install --frozen-lockfile --ignore-scripts/);
	assert.match(
		workflow,
		/if: steps\.format\.outputs\.changed == 'true'\s+uses: autofix-ci\/action@[a-f0-9]{40}(?=\s|$)/,
	);
	assert.match(workflow, /fail-fast: false/);
	assert.ok(
		workflow.includes(
			"env.DEPENDABOT == 'true' && 'chore: format code with Biome [dependabot skip]' || 'chore: format code with Biome'",
		),
	);
});
