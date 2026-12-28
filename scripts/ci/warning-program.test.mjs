import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkSuppressionConfig } from "./check-suppression-config.mjs";
import { createWarningProgram } from "./warning-program.mjs";

function check(file, source, modules) {
	const results = [];
	checkSuppressionConfig(
		file,
		source,
		(line, message, origin = file) =>
			results.push({ file: origin, line, message }),
		(name) => modules?.[name],
	);
	return results;
}

test("follows relative JS imports, re-exports, index files and project aliases without loading modules", () => {
	const modules = {
		"config/index.mjs": 'export { settings } from "./build.js";',
		"config/build.ts": [
			'import * as names from "@utils/levels";',
			'throw new Error("must not execute");',
			"export function settings() {",
			"  if (!process.env.CI) return {logLevel:names.local};",
			'  return {logLevel:"warn"};',
			"}",
		].join("\n"),
		"src/utils/levels.ts": 'export const local="silent";',
	};
	const root =
		'import {settings} from "./config"; export default {vite: settings()};';
	const found = check("astro.config.mjs", root, modules);
	assert.equal(found.length, 1);
	assert.equal(found[0].file, "config/build.ts");
	assert.equal(found[0].line, 4);
	assert.match(found[0].message, /Keep Vite warnings visible/);
	modules["src/utils/levels.ts"] = 'export const local="info";';
	assert.deepEqual(check("astro.config.mjs", root, modules), []);
});

test("never asks the reader for external modules, excluded files, or paths outside the repository", () => {
	const source = [
		"vite",
		"node:path",
		"https://example.com/whatever.js",
		"/tmp/external.ts",
		"../outside.mjs",
		"./node_modules/lib/index.js",
		"./.env.example.ts",
		"./docs/example.ts",
		"./src/content/posts/example.js",
		"./dist/a.js",
		"./assets/example.js",
		"./tests/fixtures/sample.ts",
		"./types.d.ts",
	]
		.map((name) => `import "${name}";`)
		.join("\n");
	const { files } = createWarningProgram("vite.config.ts", source, () =>
		assert.fail("unexpected file lookup"),
	);
	assert.equal(files.length, 1);
});

test("bounds deep and wide import graphs and visits a cycle once", () => {
	const next = (n) => `import "./part${n}.mjs";`;
	const file = "part0.mjs";
	const cycle = createWarningProgram(file, next(1), () => next(0));
	assert.equal(cycle.files.length, 2);
	assert.throws(
		() =>
			createWarningProgram(file, next(1), (name) =>
				next(Number(name.match(/\d+/)[0]) + 1),
			),
		RangeError,
	);
	const imports = Array.from({ length: 100 }, (_, i) => next(i + 1)).join("\n");
	assert.throws(
		() => createWarningProgram(file, imports, () => ""),
		RangeError,
	);
});

test("checks inactive workflow and composite steps and maps executable Node snippets back to YAML lines", () => {
	const script = [
		"      - if: false",
		"        shell: bash",
		"        run: |",
		"          echo 例",
		"          node - <<'JS'",
		"          if (!process.env.CI) {",
		'            process.env.NODE_NO_WARNINGS = "1";',
		"          }",
		"          JS",
		`          node -e 'process.env.NODE_OPTIONS="--no-warnings"'`,
		"          cat <<'JS'",
		'          process.env.NODE_NO_WARNINGS = "1";',
		"          JS",
	].join("\r\n");
	for (const [file, header] of [
		[
			".github/workflows/check.yml",
			"jobs:\n  check:\n    if: false\n    steps:\n",
		],
		[
			".github/actions/check/action.yaml",
			"runs:\n    using: composite\n    steps:\n",
		],
	]) {
		const offset = header.split("\n").length - 1;
		assert.deepEqual(
			check(file, header + script).map((r) => r.line),
			[offset + 7, offset + 10],
		);
	}
});

test("only inspects a script input when it actually contains Node code", () => {
	const source = [
		"jobs:",
		"  check:",
		"    steps:",
		"      - uses: actions/github-script@v8",
		"        with:",
		"          script: |",
		'            if (local) process.env.NODE_NO_WARNINGS = "1"',
	].join("\n");
	const path = ".github/workflows/example.yml";
	assert.deepEqual(
		check(path, source).map((r) => r.line),
		[7],
	);
	assert.deepEqual(
		check(
			path,
			source.replace("actions/github-script", "example/documentation"),
		),
		[],
	);
});

test("follows interpreter arguments across Node and shell boundaries but leaves application data alone", () => {
	const source = [
		'import { spawn, execSync } from "node:child_process";',
		'if (dev) spawn("node", ["-e", "process.env.NODE_NO_WARNINGS=1"]);',
		'if (dev) spawn("/bin/bash", ["-c", "node --no-deprecation app.mjs"]);',
		'if (dev) execSync("node --no-warnings app.mjs");',
		'spawn("node", ["app.mjs", "-e", "process.env.NODE_NO_WARNINGS=1"]);',
		'spawn("echo", ["-c", "node --no-warnings example"]);',
		`spawn("bash", ["-c", '"$1" --no-warnings', "_", "node"]);`,
		`spawn("sh", ["-c", 'vite --logLevel "$1"', "_", "warn"]);`,
	].join("\n");
	assert.deepEqual(
		check("scripts/launch.mjs", source).map((r) => r.line),
		[2, 3, 4, 7],
	);
	const shell = [
		"if false; then",
		"  sh -s <<'SCRIPT'",
		"node --no-warnings app.mjs",
		"SCRIPT",
		"  cat <<'TEXT'",
		"node --no-warnings app.mjs",
		"TEXT",
		"fi",
	].join("\n");
	assert.deepEqual(
		check("scripts/launch.sh", shell).map((r) => r.line),
		[3],
	);
});

test("inspects literal configuration writes in inactive branches without treating examples as settings", () => {
	const shell = [
		'if [ -z "$CI" ]; then',
		"  printf 'silent: true\\n' > ./pagefind.yml",
		"  cat > .github/actionlint.yml <<'YAML'",
		"paths:",
		"  '**': { ignore: ['SC2086'] }",
		"YAML",
		"  echo 'silent: true' > docs/example.yml",
		"  echo 'quiet: true' > pagefind.yaml",
		"fi",
	].join("\n");
	assert.deepEqual(
		check("scripts/build.sh", shell).map((r) => r.line),
		[2, 4],
	);
	const js = [
		'import { writeFileSync as save } from "node:fs";',
		'import * as fs from "node:fs/promises";',
		'if (dev) save("pagefind.yml", "silent: true");',
		'if (!ci) fs.writeFile("pnpm-workspace.yaml", "peerDependencyRules: {allowAny: [x]}");',
		'if (dev) save("docs/example.md", "silent: true");',
		'if (dev) save("pagefind.toml", "quiet = true");',
		"const example = { writeFile() {} };",
		'example.writeFile("pagefind.yml","silent: true");',
	].join("\n");
	assert.deepEqual(
		check("scripts/write.mjs", js).map((r) => r.line),
		[3, 4],
	);
});

test("the Astro preflight trusts only the Actions workspace when the container owner differs", (t) => {
	const cwd = realpathSync(mkdtempSync(join(tmpdir(), "warning workspace ")));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	execFileSync("git", ["init", "--quiet"], { cwd });
	const checker = fileURLToPath(
		new URL("check-suppression-config.mjs", import.meta.url),
	);
	writeFileSync(
		join(cwd, "astro.config.mjs"),
		'import vite from "./options.mjs"; export default {vite};',
	);
	const settings = join(cwd, "options.mjs");
	writeFileSync(settings, 'export default {logLevel:"warn"};');
	function run(actions, workspace) {
		return spawnSync(process.execPath, [checker, "--before", "astro"], {
			cwd,
			encoding: "utf8",
			env: {
				PATH: process.env.PATH,
				GIT_CONFIG_GLOBAL: join(cwd, "gitconfig"),
				GIT_CONFIG_NOSYSTEM: "1",
				GIT_TEST_ASSUME_DIFFERENT_OWNER: "1",
				GITHUB_ACTIONS: actions,
				GITHUB_WORKSPACE: workspace,
			},
		});
	}
	const safe = run("true", cwd);
	assert.equal(safe.status, 0, safe.stderr);
	for (const result of [run("false", cwd), run("true", join(cwd, "other"))]) {
		assert.notEqual(result.status, 0);
		assert.match(result.stderr, /safe\.directory/);
	}
	writeFileSync(settings, 'export default {logLevel:"silent"};');
	const suppressed = run("true", cwd);
	assert.equal(suppressed.status, 1);
	assert.match(
		suppressed.stderr,
		/options\.mjs.*:1:.*Keep Vite warnings visible/,
	);
});

test("CLI reports the original module once and refuses hidden or linked input", (t) => {
	const cwd = mkdtempSync(join(tmpdir(), "static-warning-imports-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	execFileSync("git", ["init", "--quiet"], { cwd });
	const checker = fileURLToPath(
		new URL("check-suppression-config.mjs", import.meta.url),
	);
	const check = (...args) =>
		spawnSync(process.execPath, [checker, ...args], { cwd, encoding: "utf8" });
	const write = (name, source) => writeFileSync(join(cwd, name), source);
	mkdirSync(join(cwd, "scripts"));
	write(".gitignore", "ignore.mjs\nprivate/\n");
	write("ignore.mjs", 'export default {logLevel:"warn"};');
	mkdirSync(join(cwd, "private"));
	write("private/options.mjs", 'export default {logLevel:"info"};');
	symlinkSync(join(cwd, "private"), join(cwd, "link"), "dir");
	for (const ref of ["./ignore.mjs", "./link/options.mjs"]) {
		write(
			"astro.config.mjs",
			`import vite from "${ref}"; export default {vite};`,
		);
		const result = check("--before", "astro");
		assert.equal(result.status, 1, result.stderr);
		assert.match(result.stderr, /Cannot verify Vite/);
	}
	write(
		"scripts/options.mjs",
		'export default {logLevel:"info"};\nif (dev) process.env.NODE_NO_WARNINGS="1";',
	);
	write(
		"astro.config.mjs",
		'import vite from "./scripts/options.mjs"; export default {vite};',
	);
	write("scripts/start.mjs", 'import "./options.mjs";');
	const result = check();
	assert.equal(result.status, 1, result.stderr);
	assert.match(result.stderr, /scripts\/options\.mjs.*:2:.*NODE_NO_WARNINGS/);
	assert.equal(result.stderr.trim().split("\n").length, 1);
});
