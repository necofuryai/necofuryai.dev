import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const guard = new URL("guard-generated-modules.mjs", import.meta.url).href;
const runner = fileURLToPath(new URL("run-checked-tool.mjs", import.meta.url));
const bad = 'process.env.NODE_OPTIONS="--disable-warning=PRIVATE_MARKER";';
const url = (source) => `data:text/javascript,${encodeURIComponent(source)}`;

function fixture(t) {
	const cwd = mkdtempSync(join(tmpdir(), "generated modules "));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	const write = (path, source) => {
		const file = join(cwd, path);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, source, { mode: 0o755 });
	};
	function run(...args) {
		return spawnSync(process.execPath, ["--import", guard, ...args], {
			encoding: "utf8",
			cwd,
			env: { PATH: process.env.PATH },
		});
	}
	return { cwd, write, run };
}

function blocked(result) {
	assert.equal(result.status, 1, result.stderr);
	assert.doesNotMatch(result.stderr, /PRIVATE_MARKER/);
	assert.match(result.stderr, /warning/i);
	assert.doesNotMatch(result.stdout, /ran/);
}

test("checks generated ESM, CommonJS and data modules before evaluation without leaking source", (t) => {
	const { write, run } = fixture(t);
	for (const extension of ["mjs", "cjs"]) {
		const path = `tmp/generated.${extension}`;
		write(path, `console.log('ran');${bad}`);
		blocked(run(path));
		write(path, "console.log('ok');");
		const good = run(path);
		assert.equal(good.status, 0, good.stderr);
		assert.equal(good.stdout.trim(), "ok");
	}
	blocked(run("--import", url(`console.log('ran');${bad}`), "-e", "0"));
	blocked(run("-e", `console.log('ran');${bad}`));
	blocked(run("--print", `console.log('ran');${bad}`));
	const print = run("-p", "1 + 2");
	assert.equal(print.status, 0, print.stderr);
	assert.equal(print.stdout.trim(), "3");
});

test("checks only modules actually loaded from the Actions temporary directory", (t) => {
	const { cwd, write } = fixture(t);
	write("runner/generated.mjs", `console.log("ran");${bad}`);
	write("project/entry.mjs", "await import(process.argv[2]);");
	const result = spawnSync(
		process.execPath,
		["--import", guard, "entry.mjs", "../runner/generated.mjs"],
		{
			cwd: join(cwd, "project"),
			encoding: "utf8",
			env: { GITHUB_ACTIONS: "true", RUNNER_TEMP: join(cwd, "runner") },
		},
	);
	blocked(result);
});

test("follows computed module URLs at load time even when import errors are caught", (t) => {
	const { write, run } = fixture(t);
	write(
		"example.mjs",
		[
			'const contents = Buffer.from(process.argv[2], "base64").toString();',
			'await import("data:text/javascript," + encodeURIComponent(contents)).catch(() => {});',
		].join("\n"),
	);
	const encoded = Buffer.from(`console.log('ran');${bad}`).toString("base64");
	blocked(run("example.mjs", encoded));
});

test("keeps source examples, application arguments and unrelated modules out of runtime diagnostics", (t) => {
	const { write, run } = fixture(t);
	write("scripts/unused.mjs", bad);
	write(
		"scripts/main.mjs",
		[
			`const fixture = ${JSON.stringify(bad)};`,
			"console.log(process.argv[2]);",
		].join("\n"),
	);
	const good = run("scripts/main.mjs", "--no-warnings");
	assert.equal(good.status, 0, good.stderr);
	assert.equal(good.stdout.trim(), "--no-warnings");
});

test("the pnpm launcher fails even if a parent ignores a blocked child's status", (t) => {
	const { cwd, write } = fixture(t);
	write(
		"pnpm",
		'#!/bin/sh\nexport npm_lifecycle_event=check\nexec node parent.cjs "$@"\n',
	);
	write(
		"parent.cjs",
		[
			'const cp = require("node:child_process");',
			"const args = JSON.parse(process.env.TEST_ARGS);",
			"cp.spawnSync(process.execPath, args);",
			'console.log(process.argv.slice(2).join("|"));',
		].join("\n"),
	);
	const run = (args) =>
		spawnSync(process.execPath, [runner, "pnpm", "check"], {
			cwd,
			encoding: "utf8",
			env: {
				PATH: [cwd, dirname(process.execPath), process.env.PATH].join(":"),
				TMPDIR: cwd,
				TEST_ARGS: JSON.stringify(args),
				NODE_OPTIONS: "--trace-warnings",
			},
		});
	const ok = run(["-e", "0"]);
	assert.equal(ok.status, 0, ok.stderr);
	assert.match(ok.stdout, /\bcheck\b/);
	for (const args of [
		["--disable-warning=PRIVATE_MARKER", "-e", "0"],
		["--import", url(bad), "-e", "0"],
	])
		blocked(run(args));
	write("pnpm", "#!/bin/sh\nexec node -e '0'\n");
	assert.match(run([]).stderr, /warning checks did not run/);
	assert.deepEqual(readdirSync(cwd).sort(), ["parent.cjs", "pnpm"]);
});
