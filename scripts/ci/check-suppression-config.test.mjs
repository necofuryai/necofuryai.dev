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
import { checkSuppressionConfig } from "./check-suppression-config.mjs";

const workflow = ".github/workflows/ci.yml";
const expression = (value) => `\${{ ${value} }}`;
function issues(file, source) {
	const results = [];
	checkSuppressionConfig(file, source, (line, message) =>
		results.push({ line, message }),
	);
	return results;
}

test("rejects actionlint path exclusions in either config file", () => {
	for (const ext of ["yaml", "yml"]) {
		const file = `.github/actionlint.${ext}`;
		const settings = [
			"self-hosted-runner: { labels: [custom] }",
			"paths:",
			"  '.github/workflows/*.yml':",
			"    ignore: ['runner-label']",
		].join("\n");
		const [issue] = issues(file, settings);
		assert.equal(issue.line, 4);
		assert.match(issue.message, /actionlint/);
		assert.deepEqual(
			issues(file, settings.replace("['runner-label']", "[]")),
			[],
		);
		assert.deepEqual(issues(file, "# ignore: ['example']"), []);
	}
});

test("keeps peer and deprecation checks effective without blocking unrelated pnpm settings", () => {
	const rules = [
		"pmOnFail: ignore",
		"overrides: { example: '1.0.1' }",
		"peerDependencyRules:",
		"  ignoreMissing: [react]",
		"  allowedVersions: { react: '17' }",
		"  allowAny: ['@group/*']",
		"allowedDeprecatedVersions: { example: '*' }",
		"nodeOptions: --no-warnings",
		"extraEnv: { NODE_NO_WARNINGS: '1' }",
	].join("\n");
	const found = issues("pnpm-workspace.yaml", rules);
	assert.deepEqual(
		found.map(({ line }) => line),
		[4, 5, 6, 7, 8, 9],
	);
	assert.deepEqual(
		issues(
			"pnpm-workspace.yaml",
			[
				"pmOnFail: ignore",
				"overrides: { example: '1.0.1' }",
				"peerDependencyRules: { ignoreMissing: [], allowedVersions: {}, allowAny: [] }",
				"allowedDeprecatedVersions: {}",
				"nodeOptions: --trace-warnings",
			].join("\n"),
		),
		[],
	);
});

test("only checks warn-only on Dependency Review steps, including aliases", () => {
	const source = [
		"jobs:",
		"  check:",
		"    steps:",
		"      - uses: example/another-action@v1",
		"        with: &opts { warn-only: 'true' }",
		"      - uses: actions/dependency-review-action@v5",
		"        with: *opts",
		"      - uses: actions/dependency-review-action@v5",
		"        with: { warn-only: false, license-check: false }",
	].join("\n");
	assert.deepEqual(
		issues(workflow, source).map(({ line }) => line),
		[5],
	);
	assert.deepEqual(issues(workflow, source.replace("'true'", "false")), []);
	for (const flag of [
		"true",
		"' true '",
		`"\${{ true }}"`,
		`"\${{ 'true' }}"`,
	]) {
		assert.equal(
			issues(workflow, source.replace("'true'", flag)).length,
			1,
			flag,
		);
	}
});

test("checks workflow, job and step environments, and actual shell commands", () => {
	const source = [
		"env: { NODE_NO_WARNINGS: 1 }",
		"jobs:",
		"  check:",
		"    env: { NODE_OPTIONS: '--trace-warnings --no-deprecation' }",
		"    steps:",
		"      - env: { SHELLCHECK_OPTS: '-eSC2086' }",
		"        run: |",
		"          echo '日本語の例'",
		'          "$RUNNER_TEMP/actionlint" -ignore "SC2086"',
		"          node --no-warnings --test",
		"      - run: >-",
		"          echo 'コメント'",
		"",
		"          pagefind --silent",
		"      - shell: python",
		"        run: print('node --no-warnings')",
	].join("\r\n");
	assert.deepEqual(
		issues(workflow, source).map(({ line }) => line),
		[1, 4, 6, 9, 10, 14],
	);
});

test("requires a known false for Dependency Review, including workflow expressions", () => {
	const prefix = [
		"jobs:",
		"  review:",
		"    steps:",
		"      - uses: actions/dependency-review-action@v5",
		"        with:",
		"          warn-only: ",
	].join("\n");
	for (const value of [
		"false",
		"'false'",
		expression("false"),
		expression("'false'"),
	])
		assert.deepEqual(issues(workflow, prefix + value), [], value);
	for (const value of [
		expression("inputs.warn_only"),
		expression("github.event_name == 'pull_request'"),
		"true",
	]) {
		const found = issues(workflow, prefix + value);
		assert.equal(found.length, 1);
		assert.equal(found[0].line, 6);
		assert.match(found[0].message, /warn-only/);
	}
});

test("checks container.env, pnpm substitutions and unresolved values only at warning controls", () => {
	const source = [
		"env:",
		`  NODE_NO_WARNINGS: ${expression("vars.FLAG")}`,
		`  OTHER: ${expression("vars.FLAG")}`,
		"jobs:",
		"  a:",
		"    container:",
		"      image: node:24",
		"      env:",
		"        NODE_NO_WARNINGS: '1'",
		`        PAGEFIND_SILENT: ${expression("inputs.silent")}`,
		"    steps:",
		"      - env:",
		`          NODE_OPTIONS: ${expression("'--trace-warnings'")}`,
		`          SHELLCHECK_OPTS: ${expression("vars.OPTIONS")}`,
		"        run: echo ok",
	].join("\n");
	assert.deepEqual(
		issues(workflow, source).map(({ line }) => line),
		[2, 9, 10, 14],
	);
	const settings = [
		`nodeOptions: "\${BUILD_FLAGS}"`,
		"extraEnv:",
		`  WRANGLER_LOG: "\${LOG_LEVEL}"`,
		`  OTHER: "\${DATA}"`,
	].join("\n");
	assert.deepEqual(
		issues("pnpm-workspace.yaml", settings).map(({ line }) => line),
		[1, 3],
	);
});

test("checks Actions substitutions in shell words without evaluating data or losing line numbers", () => {
	const source = [
		"jobs:",
		"  a:",
		"    steps:",
		"      - run: |",
		`          echo "例 \${{ '}}' }}"`,
		`          node \${{ '--no-warnings' }} app.js`,
		`          node \${{ '--trace-warnings' }} app.js`,
		`          node "\${{ inputs.flags }}" app.js`,
		`          vite --logLevel=\${{ 'warn' }}`,
		`          vite --logLevel="\${{ vars.LEVEL }}"`,
		`          node app.js "\${{ inputs.data }}"`,
		"          cat <<'EXAMPLE'",
		`          export NODE_OPTIONS="\${{ vars.OPTS }}"`,
		"          EXAMPLE",
		`          actionlint -shellcheck=\${{ '' }}`,
	].join("\r\n");
	assert.deepEqual(
		issues(workflow, source).map(({ line }) => line),
		[6, 8, 10, 15],
	);
});

test("checks actual command options and environment assignments in scripts", () => {
	for (const script of [
		"actionlint --ignore='.*'",
		"actionlint -shellcheck=",
		"actionlint --shellcheck ''",
		"node --no-warnings --test",
		"node --test-concurrency 1 --no-warnings --test",
		"node --no_deprecation app.mjs",
		"node --disable-warning=DEP0001 app.mjs",
		"NODE_NO_WARNINGS=1 pnpm build",
		"env NODE_OPTIONS='--no-warnings' node app.mjs",
		'export NODE_OPTIONS="$NODE_OPTIONS --no-deprecation"',
		'echo "NODE_NO_WARNINGS=1" >> "$GITHUB_ENV"',
		"astro build && pagefind --site dist --silent",
		"astro build --silent",
		"pnpm exec astro sync --silent",
		"astro --silent check",
		"wrangler dev --log-level error",
		"pnpm exec vite --logLevel=error",
		"pnpm --config.verify-deps-before-run=error exec vite --logLevel silent",
		"pnpm --config.verify-deps-before-run=error exec node --no-warnings --test",
		"pnpm --config.node-options=--no-deprecation run build",
		"vite build -l silent",
	]) {
		const source = JSON.stringify({ scripts: { build: script } });
		assert.equal(issues("package.json", source).length, 1, script);
		assert.equal(issues("scripts/build.sh", script).length, 1, script);
	}
});

test("ignores example text, heredocs, unrelated tools and application arguments", () => {
	const script = [
		"curl --silent --show-error https://example.com",
		"astro build -- --silent",
		"actionlint -shellcheck /usr/bin/shellcheck",
		"SHELLCHECK_OPTS='--enable=all' actionlint",
		"SHELLCHECK_OPTS='--severity=style' actionlint",
		"node app.mjs --no-warnings",
		"node --test-name-pattern '--no-warnings' --test",
		"pnpm --config.verify-deps-before-run=error exec node app.mjs --no-warnings",
		"node -e 'console.log(\"--no-warnings\")'",
		"echo 'NODE_NO_WARNINGS=1'",
		"cat <<'EXAMPLE'",
		"export NODE_OPTIONS=--no-deprecation",
		"actionlint -ignore '.*'",
		"EXAMPLE",
		"NODE_NO_WARNINGS=0 node --trace-warnings app.mjs",
		"pagefind --site dist --quiet",
		"pnpm exec vite --logLevel warn",
		"wrangler dev --log-level warn",
	].join("\n");
	assert.deepEqual(
		issues(
			"package.json",
			JSON.stringify({
				description: "node --no-warnings",
				scripts: { example: script },
			}),
		),
		[],
	);
	assert.deepEqual(issues("example.bash", script), []);
});

test("checks Pagefind settings without rejecting quiet mode", () => {
	for (const [ext, source] of [
		["yml", "silent: true"],
		["yaml", "silent: true"],
		["json", '{"silent":true}'],
		["toml", "silent = true"],
	]) {
		assert.equal(issues(`pagefind.${ext}`, source).length, 1);
		assert.deepEqual(
			issues(`pagefind.${ext}`, source.replace("silent", "quiet")),
			[],
		);
	}
});

test("the CLI checks configuration without executing it or scanning articles and fixtures", (t) => {
	const cwd = mkdtempSync(join(tmpdir(), "suppression-config-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	execFileSync("git", ["init", "--quiet"], { cwd });
	const command = fileURLToPath(
		new URL("check-suppression-config.mjs", import.meta.url),
	);
	const check = () =>
		spawnSync(process.execPath, [command], { cwd, encoding: "utf8" });
	const write = (name, content) => writeFileSync(join(cwd, name), content);
	for (const dir of ["docs", "src/content/posts", "tests", ".github/workflows"])
		mkdirSync(join(cwd, dir), { recursive: true });
	for (const file of [
		"README.md",
		"docs/example.sh",
		"src/content/posts/post.md",
		"tests/fixture.yml",
	])
		write(file, "node --no-warnings\nwarn-only: true");
	write("tests/example.test.mjs", 'const sample = "actionlint -ignore";');
	write(
		"astro.config.mjs",
		'throw new Error("Do not execute");\nexport default { vite: { logLevel: "warn" } };',
	);
	write(
		"package.json",
		JSON.stringify({ scripts: { build: "pagefind --site dist --quiet" } }),
	);
	execFileSync("git", ["add", "."], { cwd });
	const clean = check();
	assert.equal(clean.status, 0, clean.stderr);
	write("astro.config.mjs", 'export default { vite: { logLevel: "silent" } };');
	write(".github/actionlint.yml", "paths:\n  '**':\n    ignore: [SC2086]");
	write(
		workflow,
		"jobs:\n  check:\n    steps:\n      - run: node --no-warnings",
	);
	const bad = check();
	assert.equal(bad.status, 1);
	assert.match(bad.stderr, /astro\.config\.mjs.*:1:.*logLevel/);
	assert.match(bad.stderr, /actionlint\.yml.*:3:.*ignore/);
	assert.match(bad.stderr, /ci\.yml.*:4:.*Node\.js/);
	assert.equal(bad.stderr.trim().split("\n").length, 3);
});

test("CI enforces the warning policy and retains Astro, Pagefind and Wrangler diagnostics", () => {
	const read = (path) =>
		readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
	const { scripts } = JSON.parse(read("package.json"));
	assert.equal(scripts.check, "astro check --minimumFailingSeverity warning");
	assert.match(scripts.build, /\bpagefind --site dist --quiet$/);
	assert.match(read("scripts/local-worker.mjs"), /"--log-level",\s*"warn"/);
	assert.match(
		read(".github/workflows/build.yml"),
		/--before astro\n +node scripts\/ci\/run-checked-tool\.mjs pnpm check$/m,
	);
	assert.match(
		read(".github/workflows/biome.yml"),
		/^ +run: node scripts\/ci\/check-suppression-config\.mjs$/m,
	);
});
