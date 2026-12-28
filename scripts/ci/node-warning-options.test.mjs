import assert from "node:assert/strict";
import { test } from "node:test";
import { checkNodeWarnings } from "./node-warning-options.mjs";

function diagnostics(source, filename = "scripts/task.mjs", files = {}) {
	const results = [];
	checkNodeWarnings(
		filename,
		source,
		(line, message, file) => {
			assert.doesNotMatch(message, /private/i);
			results.push({ line, message, file });
		},
		(name) => files[name],
	);
	return results;
}

function lines(source, filename) {
	return diagnostics(source, filename).map(({ line }) => line);
}

test("checks direct and aliased warning writes on every branch", () => {
	const source = [
		'process.env.NODE_OPTIONS = "--no-warnings";',
		'const key = "NODE_" + "NO_WARNINGS";',
		"const { env: vars } = process;",
		"if (dev) vars[key] ||= 1;",
		'if (false) Object.assign(process.env, { PAGEFIND_SILENT: "true" });',
		'process.env = { ...process.env, WRANGLER_LOG: debug ? "none" : "warn" };',
		"process.env.NODE_OPTIONS = privateValue();",
	].join("\r\n");
	for (const ext of ["cjs", "mjs", "ts"]) {
		const results = diagnostics(source, `scripts/run.${ext}`);
		assert.deepEqual(
			results.map(({ line }) => line),
			[1, 4, 5, 6, 7],
		);
		assert.match(results.at(-1).message, /verifiable.*NODE_OPTIONS/);
	}
});

test("resolves child_process imports, command aliases and conditional argv", () => {
	const source = [
		'import { spawnSync as run } from "node:child_process";',
		'import * as cp from "child_process";',
		'import { execPath as node } from "node:process";',
		'const flag = "warnings" as const;',
		`const args = dev ? [\`--no-\${flag}\`] : ["--trace-warnings"];`,
		'if (!isCI) run("node", [...args, "script.mjs"]);',
		'const start = cp["execFile"];',
		'if (false) start(node, ["--disable-warning", "PRIVATE"]);',
		"let flags = [];",
		'if (local) flags = ["--no-deprecation"];',
		"cp.spawn(process.execPath, flags);",
	].join("\n");
	assert.deepEqual(lines(source, "scripts/run.mts"), [6, 8, 11]);
});

test("checks shell strings without running commands or inspecting example data", () => {
	const source = [
		'const { execSync: run } = require("node:child_process");',
		'if (false) run("cd scripts && node --no-warnings task.mjs");',
		'require("child_process").exec("NODE_NO_WARNINGS=1 npm run test");',
		'run("echo node --no-warnings");',
		'run("node task.mjs --no-warnings");',
	].join("\n");
	assert.deepEqual(lines(source, "scripts/run.cjs"), [2, 3]);
});

test("checks branch-local edits to launch arrays and environment objects", () => {
	const source = [
		'import { spawn, fork } from "node:child_process";',
		'const flags = ["--trace-warnings"];',
		"const env = { ...process.env };",
		'if (debug) flags.push("--no-warnings");',
		'if (local) env.NODE_OPTIONS = "--no-deprecation";',
		'spawn(process.execPath, [...flags, "app.mjs"]);',
		'fork("app.mjs", { env });',
		'const script = ["app.mjs"];',
		'if (local) script.push("--no-warnings");',
		'spawn("node", script);',
		'if (local) script.unshift("--no-deprecation");',
		'spawn("node", script);',
	].join("\n");
	assert.deepEqual(lines(source), [6, 7, 12]);
});

test("keeps commands and flags paired across calls to a shared wrapper", () => {
	const source = [
		'import { spawnSync } from "node:child_process";',
		"function launch(tool, args) { spawnSync(tool, [...args]); }",
		'launch("echo", ["--no-warnings"]);',
		'launch("node", ["app.js"]);',
	].join("\n");
	assert.deepEqual(lines(source), []);
	assert.deepEqual(
		lines(`${source}\nif (dev) launch("node", ["--no-warnings"]);`),
		[2],
	);
});

test("keeps command and argv branches paired and skips later assignments", () => {
	const start = 'import { spawnSync as run } from "node:child_process";\n';
	for (const body of [
		'let cmd,args; if(dev){cmd="node";args=["--trace-warnings","app.js"]}else{cmd="echo";args=["--no-warnings"]} run(cmd,args);',
		'let cmd,args; switch(mode){case "dev": cmd="node";args=["app.js"];break;default: cmd="echo";args=["--no-warnings"]} run(cmd,args);',
		'const cmd = dev ? "node" : "echo"; const args = dev ? ["app.js"] : ["--no-warnings"]; run(cmd,args);',
		'run(dev ? "node" : "echo", dev ? ["app.js"] : ["--no-warnings"]);',
		'let args=["--trace-warnings","app.js"]; run("node",args); args=["--no-warnings"]; run("echo",args);',
	]) {
		assert.deepEqual(lines(start + body), [], body);
		assert.deepEqual(
			lines(start + body.replace('"echo"', '"node"')),
			[2],
			body,
		);
	}
	assert.deepEqual(
		lines(
			start +
				'run(dev ? "node" : "echo", other ? ["app.js"] : ["--no-warnings"]);',
		),
		[2],
	);
});

test("hands child interpreters to the nested checker at the launch line", () => {
	const source = [
		'import { spawnSync, execFile, execSync, fork } from "node:child_process";',
		'if (dev) spawnSync("bash", ["-c", "node --no-warnings"]);',
		'if (dev) execFile(process.execPath, ["-e", "process.env.NODE_NO_WARNINGS = 1"]);',
		'if (dev) execSync("node --no-warnings");',
		'fork("app.js", ["-e", "data"]);',
		"execSync(getCommand());",
	].join("\n");
	const received = [];
	const found = [];
	checkNodeWarnings(
		"scripts/task.mjs",
		source,
		(line, message) => {
			found.push([line, message]);
		},
		undefined,
		{
			checkNested(argv, reportIssue) {
				received.push(argv);
				reportIssue("nested");
			},
		},
	);
	assert.deepEqual(received, [
		["bash", "-c", "node --no-warnings"],
		["node", "-e", "process.env.NODE_NO_WARNINGS = 1"],
		["sh", "-c", "node --no-warnings"],
	]);
	assert.deepEqual(found, [
		[2, "nested"],
		[3, "nested"],
		[4, "nested"],
	]);
});

test("discards initial flags only when every branch overwrites them", () => {
	const start =
		'import { spawn } from "node:child_process"; let args=["--no-warnings"];\n';
	const finish = '\nspawn("node",args);';
	for (const assignment of [
		'if (dev) args=["app.js"]; else args=["test.js"];',
		'switch(mode){case "dev": args=["app.js"];break;default: args=["test.js"];}',
	])
		assert.deepEqual(lines(start + assignment + finish), []);
	assert.deepEqual(lines(`${start}if(dev) args=["app.js"];${finish}`), [3]);
});

test("distinguishes a long list of arguments from too many conditional alternatives", () => {
	const start =
		'import { spawn } from "node:child_process"; const args=["--no-warnings"];\n';
	const finish = '\nspawn("node",args);';
	const additions = 'args.push("data");'.repeat(12);
	assert.deepEqual(lines(start + additions + finish), [3]);
	assert.deepEqual(
		lines(start.replace("--no-warnings", "main.js") + additions + finish),
		[],
	);
	const branches = Array.from(
		{ length: 8 },
		(_, n) => `if(flag${n}) args.push("data");`,
	).join(" ");
	const issues = diagnostics(start + branches + finish);
	assert.equal(issues.length, 1);
	assert.match(issues[0].message, /limits/);
});

test("tracks options separately from application arguments and inherited settings", () => {
	const source = [
		'import cp from "node:child_process";',
		'const env = { ...process.env, NODE_NO_WARNINGS: local ? "1" : "0" };',
		"const options = { env };",
		'if (local) cp.execFileSync("git", { ...options });',
		'cp.spawn("node", ["app.js"], options);',
		'cp.fork("app.js", ["--no-warnings"], { execArgv: [...process.execArgv] });',
		'cp.fork("app.js", { execArgv: ["--no-deprecation"] });',
		'cp.fork("app.js", [], { execArgv: privateValue });',
		'cp.exec("echo visible", { env: { ...env, NODE_NO_WARNINGS: 0 } });',
	].join("\n");
	assert.deepEqual(lines(source), [4, 5, 7, 8]);
});

test("follows direct helper calls and returned values across local imports", () => {
	const results = diagnostics(
		[
			'import * as worker from "./worker.js";',
			'const flags = () => ["dev", "--log-level", "error"];',
			"if (debug) worker.start(flags());",
		].join("\n"),
		"scripts/task.ts",
		{
			"scripts/worker.ts": [
				'import { fork } from "node:child_process";',
				'import { fileURLToPath } from "node:url";',
				'const cli = fileURLToPath(import.meta.resolve("wrangler"));',
				"export function start(args) {",
				'  return fork(cli, [...args, "--env", "local"]);',
				"}",
				'if (false) process.env.NODE_NO_WARNINGS = "1";',
			].join("\n"),
		},
	);
	assert.deepEqual(
		results.map(({ file, line }) => [file, line]),
		[
			["scripts/worker.ts", 5],
			["scripts/worker.ts", 7],
		],
	);
	assert.match(results[0].message, /wrangler/);
});

test("ignores unrelated bindings, examples, script arguments and runtime forwarding", () => {
	const source = [
		'import { spawnSync } from "node:child_process";',
		'// process.env.NODE_OPTIONS = "--no-warnings"',
		'const example = "spawnSync(node, [--no-warnings])";',
		'const fixture = { env: { NODE_NO_WARNINGS: "1" }, spawn() {} };',
		'fixture.spawn("node", ["--no-warnings"]);',
		'function set(process) { process.env.NODE_NO_WARNINGS = "1"; }',
		'function start(spawnSync) { spawnSync("node", ["--no-warnings"]); }',
		'function exampleCall(require) { require("child_process").spawn("node", ["--no-warnings"]); }',
		'export function relay(args) { spawnSync("pagefind", [...args, "--quiet"]); }',
		"const defaults = { PAGEFIND_SILENT: false };",
		'spawnSync("git", { env: defaults });',
		"const opts = { env: { ...process.env, OTHER: privateValue } };",
		'spawnSync("node", ["--import", loader, "script.mjs", "--no-warnings"], opts);',
		'spawnSync("node", ["--", entry, ...argv], { env: process.env });',
		'spawnSync("pagefind", args, { stdio: "inherit" });',
		'process.env.NODE_NO_WARNINGS = "0";',
	].join("\n");
	assert.deepEqual(diagnostics(source), []);
});

test("bounds recursive expansion and never executes source code", () => {
	const source = ['throw Error("private");', 'const v0 = "value";'];
	for (let n = 1; n <= 60; n++)
		source.push(`const v${n} = v${n - 1} + v${n - 1};`);
	source.push("const cycle = () => cycle();");
	source.push("process.env.NODE_OPTIONS = cycle() ?? v60;");
	assert.deepEqual(lines(source.join("\n")), [source.length]);
});
