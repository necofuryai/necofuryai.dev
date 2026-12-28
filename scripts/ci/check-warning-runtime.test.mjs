import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
	assertWarningsVisible,
	checkAstroWarnings,
} from "./warning-policy.mjs";

const runtime = new URL("./check-warning-runtime.mjs", import.meta.url);
const cli = fileURLToPath(
	new URL("./check-suppression-config.mjs", import.meta.url),
);
const read = (path) =>
	readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

function scratch(t) {
	const cwd = mkdtempSync(join(tmpdir(), "warning-settings-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	return cwd;
}

test("checks resolved Node options before any application code executes", () => {
	for (const [flags, env] of [
		[["--no-warnings"], {}],
		[["--no-deprecation"], {}],
		[[], { NODE_OPTIONS: "--trace-warnings --disable-warning=PRIVATE_MARKER" }],
		[[], { NODE_NO_WARNINGS: "1" }],
	]) {
		const result = spawnSync(
			process.execPath,
			[...flags, "--import", runtime.href, "-e", "console.log('ran')"],
			{ env, encoding: "utf8" },
		);
		assert.equal(result.status, 1);
		assert.equal(result.stdout, "");
		assert.match(result.stderr, /Node\.js/);
		assert.doesNotMatch(result.stderr, /PRIVATE_MARKER/);
	}
	const ok = spawnSync(
		process.execPath,
		["--import", runtime.href, "-e", "console.log('ran')"],
		{
			env: { NODE_OPTIONS: "--trace-warnings", NODE_NO_WARNINGS: "0" },
			encoding: "utf8",
		},
	);
	assert.equal(ok.status, 0, ok.stderr);
	assert.equal(ok.stdout.trim(), "ran");
});

test("rejects effective tool flags and environment values without showing their contents", () => {
	for (const [key, value] of [
		["PNPM_CONFIG_NODE_OPTIONS", "--no-warnings"],
		["SHELLCHECK_OPTS", "--exclude=SC2086"],
		["PAGEFIND_SILENT", "true"],
		["WRANGLER_LOG", "error"],
	]) {
		assert.throws(
			() => assertWarningsVisible(["node"], { [key]: value }),
			new RegExp(key),
		);
	}
	assert.throws(
		() =>
			assertWarningsVisible(["wrangler", "dev", "--log-level", "error"], {}),
		/wrangler/,
	);
	assert.doesNotThrow(() =>
		assertWarningsVisible(["wrangler", "dev", "--log-level", "warn"], {
			get OTHER() {
				throw new Error("unexpected read");
			},
		}),
	);
});

test("Astro checks the updated integration config before Vite applies internal defaults", () => {
	assert.match(read("astro.config.mjs"), /warningIntegration\(\)/);
	assert.match(read("astro.config.mjs"), /logLevel: "info"/);
	for (const level of [undefined, "info", "warn"]) {
		assert.doesNotThrow(() =>
			checkAstroWarnings({ config: { vite: { logLevel: level } } }),
		);
	}
	for (const level of ["error", "silent", "PRIVATE_MARKER"]) {
		const config = { vite: {} };
		config.vite.logLevel = level;
		assert.throws(
			() => checkAstroWarnings({ config }),
			(error) =>
				/logLevel/.test(error.message) &&
				!error.message.includes("PRIVATE_MARKER"),
		);
	}
});

test("requires at least one visible Astro log destination", () => {
	const logger = (level) => ({
		entrypoint: "astro/logger/node",
		config: { level },
	});
	const compose = (...loggers) => ({
		entrypoint: "astro/logger/compose",
		config: { loggers },
	});
	const check = (logger) => checkAstroWarnings({ config: { logger } });
	assert.throws(() => check(logger("error")), /Astro logger/);
	assert.throws(
		() => check(compose(logger("silent"), logger("error"))),
		/Astro logger/,
	);
	assert.doesNotThrow(() => check(compose(logger("error"), logger("warn"))));
});

test("rechecks generated configs even when Git ignores them and skips unrelated files", (t) => {
	const cwd = scratch(t);
	const run = (...args) =>
		spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" });
	execFileSync("git", ["init", "--quiet"], { cwd });
	mkdirSync(join(cwd, ".github"));
	const cases = [
		[
			"actionlint",
			".github/actionlint.yaml",
			"paths:\n  '**':\n    ignore: ['SC2086']\n",
		],
		[
			"pnpm",
			"pnpm-workspace.yaml",
			"peerDependencyRules: {allowAny: [example]}",
		],
		["pagefind", "pagefind.yml", "silent: true"],
		["astro", "astro.config.mjs", 'export default {vite:{logLevel:"silent"}}'],
	];
	writeFileSync(
		join(cwd, ".gitignore"),
		cases.map(([, file]) => file).join("\n"),
	);
	assert.equal(run().status, 0);
	for (const [, file, source] of cases) writeFileSync(join(cwd, file), source);
	for (const [target, file] of cases) {
		const result = run("--before", target);
		assert.equal(result.status, 1, result.stderr);
		assert.ok(result.stderr.includes(file), result.stderr);
		assert.equal(result.stderr.trim().split("\n").length, 1);
	}
	const all = run();
	assert.equal(all.status, 1);
	assert.equal(all.stderr.trim().split("\n").length, cases.length);
});

test("refuses symlinks, malformed files and arbitrary inspection paths", (t) => {
	const cwd = scratch(t);
	const run = (target) =>
		spawnSync(process.execPath, [cli, "--before", target], {
			cwd,
			encoding: "utf8",
		});
	const sample = join(cwd, "example.yaml");
	writeFileSync(sample, "silent: [PRIVATE_MARKER");
	symlinkSync(sample, join(cwd, "pagefind.yml"));
	for (const target of ["pagefind", "example.yaml"]) {
		const result = run(target);
		assert.equal(result.status, 1);
		assert.doesNotMatch(result.stderr, /PRIVATE_MARKER/);
	}
	writeFileSync(
		join(cwd, "pnpm-workspace.yaml"),
		"nodeOptions: [PRIVATE_MARKER",
	);
	const broken = run("pnpm");
	assert.equal(broken.status, 1);
	assert.match(broken.stderr, /Could not parse/);
	assert.doesNotMatch(broken.stderr, /PRIVATE_MARKER/);
});

test("passes the checked argv unchanged and stops on late suppression flags or files", (t) => {
	const cwd = scratch(t);
	const launch = fileURLToPath(
		new URL("./run-checked-tool.mjs", import.meta.url),
	);
	const run = (tool, ...args) =>
		spawnSync(process.execPath, [launch, tool, ...args], {
			cwd,
			encoding: "utf8",
			env: { PATH: cwd, RUNNER_TEMP: cwd },
		});
	mkdirSync(join(cwd, ".github"));
	for (const [tool, flag, file, config] of [
		["pagefind", "--silent", "pagefind.toml", "silent = true"],
		[
			"actionlint",
			"-shellcheck=",
			".github/actionlint.yml",
			"paths: {'**': {ignore: ['.*']}}",
		],
	]) {
		writeFileSync(
			join(cwd, tool),
			"#!/bin/sh\nprintf '<%s>\\n' \"$@\"\nexit 17\n",
			{ mode: 0o755 },
		);
		const ok = run(tool, "path with spaces", "literal *");
		assert.equal(ok.status, 17, ok.stderr);
		assert.equal(ok.stdout, "<path with spaces>\n<literal *>\n");
		const suppressed = run(tool, flag);
		assert.equal(suppressed.status, 1, suppressed.stderr);
		assert.equal(suppressed.stdout, "");
		assert.match(suppressed.stderr, new RegExp(tool, "i"));
		writeFileSync(join(cwd, file), config);
		const generated = run(tool);
		assert.equal(generated.status, 1, generated.stderr);
		assert.equal(generated.stdout, "");
		assert.ok(generated.stderr.includes(file));
	}
	assert.equal(run("actionlint", "-config-file", "other.yml").status, 1);
	assert.equal(run("unsupported").status, 1);
});

test("CI runs preflights in the jobs and steps that consume the settings", () => {
	const quality = read(".github/workflows/biome.yml");
	const build = read(".github/workflows/build.yml");
	const { scripts } = JSON.parse(read("package.json"));
	for (const [workflow, count] of [
		[quality, 1],
		[build, 2],
	]) {
		assert.equal(
			workflow.match(
				/node scripts\/ci\/check-warning-runtime\.mjs\s+pnpm install --frozen-lockfile/g,
			)?.length,
			count,
		);
	}
	assert.match(quality, /run-checked-tool\.mjs actionlint -color$/m);
	assert.match(build, /--before pnpm\s+pnpm peers check --lockfile-only/);
	assert.match(
		build,
		/--before astro\s+node scripts\/ci\/run-checked-tool\.mjs pnpm build/,
	);
	for (const name of [
		"check",
		"type-check",
		"check:worker",
		"test:worker",
		"test:unit",
		"build",
		"test:ui",
	]) {
		assert.ok(
			build.includes(`node scripts/ci/run-checked-tool.mjs pnpm ${name}\n`),
		);
	}
	assert.match(
		build,
		/--import \.\/scripts\/ci\/guard-generated-modules\.mjs --test/,
	);
	assert.match(
		scripts.build,
		/run-checked-tool\.mjs pagefind --site dist --quiet/,
	);
	for (const name of ["test:unit", "test:worker", "test:ui"])
		assert.match(
			scripts[name],
			/--import .\/scripts\/ci\/check-warning-runtime\.mjs/,
		);
	assert.match(
		read(".github/workflows/dependency-review.yml"),
		/warn-only: false/,
	);
});
