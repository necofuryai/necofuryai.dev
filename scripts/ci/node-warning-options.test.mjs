import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSuppressionConfig } from "./check-suppression-config.mjs";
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

function nestedLines(statements, filename = "scripts/task.mjs") {
	const found = [];
	checkSuppressionConfig(filename, statements.join("\n"), (line, message) => {
		assert.doesNotMatch(message, /private/i);
		found.push(line);
	});
	return found;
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

test("checks executable strings in eval, Function, vm and Worker without executing them", () => {
	assert.deepEqual(
		nestedLines([
			'import vm, { Script as Program } from "node:vm";',
			'import { Worker as Thread } from "node:worker_threads";',
			`const code = 'throw Error("PRIVATE"); process.env.NODE_NO_WARNINGS = 1;';`,
			"if (false) eval(code);",
			'(0, eval)("process.no" + "Deprecation = true");',
			"const compile = globalThis.Function;",
			'new compile("arg", code)();',
			"Function(code)();",
			"vm.runInThisContext(code);",
			"vm.runInNewContext(code, { process });",
			"new Program(code).runInThisContext();",
			'require("vm").runInContext(code, ctx);',
			"vm.compileFunction(code)();",
			"new Thread(code, { eval: true });",
			'new Thread("./worker.js", { execArgv: ["--disable-warning=PRIVATE"] });',
			'new Thread("./worker.js", { argv: ["--no-warnings"], workerData: code });',
			"const sample = { eval() {}, runInContext() {} };",
			"sample.eval(code); sample.runInContext(code);",
			"function example(eval, Function, vm, Worker) { eval(code); new Function(code)(); vm.runInContext(code); new Worker(code, {eval:true}); }",
			"console.log(code);",
		]),
		[4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15],
	);
});

test("limits data URL analysis to JavaScript at module and worker entry points", () => {
	const code = "process.noDeprecation = true";
	const encoded = encodeURIComponent(code);
	const base64 = Buffer.from(code).toString("base64");
	assert.deepEqual(
		nestedLines([
			`const script = "data:text/javascript,${encoded}";`,
			"await import(script);",
			`import "data:application/javascript;charset=UTF-8;base64,${base64}";`,
			'new (require("worker_threads").Worker)(new URL(script));',
			`import("data:text/plain,${encoded}");`,
			'import("data:text/javascript,%zz");',
			"console.log(script);",
			"new URL(script);",
		]),
		[2, 3, 4],
	);
});

test("distinguishes direct eval scope and Function parameters from Node globals", () => {
	assert.deepEqual(
		nestedLines(
			[
				'const code = "process.noDeprecation = true";',
				"function local(process) { eval(code); } local({});",
				"function real(process) { eval(code); } real(globalThis.process);",
				"function indirect(process) { (0, eval)(code); } indirect({});",
				'new Function("process", code)({});',
				'new Function("process", code)(process);',
				"const other = \"require('process').noDeprecation = true\";",
				'Function("require", other)(mock);',
				'Function("require", other)(require);',
			],
			"scripts/task.cjs",
		),
		[3, 4, 6, 9],
	);
});

test("keeps visible controls when checking deprecation settings, shell execution and partial arguments", () => {
	const flag = "--no-warnings";
	assert.deepEqual(
		nestedLines([
			'import cp from "node:child_process";',
			'import proc from "node:process";',
			'proc["noDeprecation"] = true;',
			"Object.assign(process, { noDeprecation: true });",
			"globalThis.process.noDeprecation = false;",
			"function example(process) { process.noDeprecation = true; }",
			`cp.execSync(\`node ${flag} \${file}\`);`,
			`cp.exec(\`node app.js ${flag} \${file}\`);`,
			'cp.spawn("node --no-deprecation app.js", { shell: true });',
			'cp.execFile("echo", ["ok && node --no-warnings"], { shell: true });',
			'cp.spawn("echo", ["ok && node --no-warnings"], { shell: false });',
			`cp.execSync(\`echo "node --no-warnings \${file}"\`);`,
		]),
		[3, 4, 7, 9, 10],
	);
});

test("checks a generated script only at a matching launch, require or import in the same source", () => {
	assert.deepEqual(
		nestedLines([
			'import { writeFileSync as write, appendFileSync } from "fs";',
			'import { execSync, spawnSync, fork } from "node:child_process";',
			'const code = "process.noDeprecation = true;";',
			'const file = "./scripts/run.mjs";',
			"fork(file);",
			"write(file, code);",
			'spawnSync(process.execPath, ["--trace-warnings", "scripts/run.mjs"]);',
			'await import("./run.mjs");',
			'fork(file, ["--no-warnings"]);',
			'execSync("node ./scripts/run.mjs");',
			'write("scripts/run.cjs", code);',
			'require("./run.cjs");',
			'const url = new URL("./task-temp.mjs", import.meta.url);',
			'await require("fs/promises").writeFile(url, code);',
			"await import(url);",
			'write("run.sh", "node --no-"); appendFileSync("run.sh", "warnings");',
			'spawnSync("bash", ["./run.sh"]);',
			'execSync("./run.sh");',
			'spawnSync("node", ["other.mjs", "scripts/run.mjs"]);',
			'execSync("echo node scripts/run.mjs");',
			'write("./scripts/run.mjs", "console.log(42)");',
			'execSync("node scripts/run.mjs");',
			'write("examples/example.mjs", code);',
			'await import("./example.mjs");',
			'if (debug) write("debug.mjs", code); else fork("debug.mjs");',
			'if (debug) fork("debug.mjs");',
			'if (debug) write("debug.mjs", ""); else write("debug.mjs", "");',
			'fork("debug.mjs");',
			'function fixture() { write("fixture.mjs", code); } fork("fixture.mjs");',
		]),
		[7, 8, 9, 10, 12, 15, 17, 18, 26],
	);
});

test("tracks actual GitHub env files across appends and recognizes only Actions core exports", () => {
	const statements = [
		'import fs from "node:fs";',
		'import { appendFile as append } from "node:fs/promises";',
		'import { exportVariable as set } from "@actions/core";',
		"const { GITHUB_ENV: path } = process.env;",
		'fs.writeFileSync(path, "OTHER<<END\\n");',
		'fs.appendFileSync(path, "NODE_NO_WARNINGS=1\\nEND\\n");',
		'await append(path, "NODE_OPTIONS<<FINISH\\n");',
		'await fs.promises.appendFile(path, "--no-deprecation\\nFINISH\\n");',
		'fs.appendFile(process.env.GITHUB_ENV, "NODE_NO_WARNINGS=1\\n", callback);',
		'fs.appendFileSync("GITHUB_ENV", "NODE_NO_WARNINGS=1\\n");',
		'fs.appendFileSync(process.env.GITHUB_OUTPUT, "NODE_NO_WARNINGS=1\\n");',
		'set("NODE_" + "OPTIONS", "--no-warnings");',
		'require("@actions/core").exportVariable("PAGEFIND_SILENT", true);',
		'set("NODE_NO_WARNINGS", "0");',
		'set("OTHER", "NODE_NO_WARNINGS=1");',
		'const core = { exportVariable() {} }; core.exportVariable("NODE_NO_WARNINGS", 1);',
	];
	assert.deepEqual(
		lines(statements.join("\n"), "scripts/task.ts"),
		[7, 9, 12, 13],
	);
	const script = [
		'core.exportVariable("NODE_OPTIONS", "--no-deprecation");',
		'function example(core) { core.exportVariable("NODE_NO_WARNINGS", 1); }',
	].join("\n");
	assert.deepEqual(lines(script), []);
	const found = [];
	checkNodeWarnings(
		"inline.mjs",
		script,
		(line) => found.push(line),
		undefined,
		{ githubScript: true },
	);
	assert.deepEqual(found, [1]);
});

test("keeps generated paths, contents and executions paired across branches", () => {
	assert.deepEqual(
		nestedLines([
			'import { writeFileSync as write } from "node:fs";',
			'import { fork } from "node:child_process";',
			'const sample = "process.noDeprecation = true;";',
			'const path = debug ? "example.js" : "app.js";',
			'const contents = debug ? sample : "console.log(1)";',
			"write(path, contents);",
			'fork("app.js");',
			'if (debug) write("debug.js", sample);',
			'if (!debug) fork("debug.js");',
			'debug && fork("debug.js");',
			'switch (mode) { case "a": write("other.js", sample); break; default: fork("other.js"); }',
			'fork("other.js");',
			"const out = debug ? process.env.GITHUB_OUTPUT : process.env.GITHUB_ENV;",
			'write(out, debug ? "NODE_NO_WARNINGS=1" : "OTHER=1");',
		]),
		[10, 12],
	);
});

test("limits generated programs only when their contents are consumed", () => {
	const examples = [
		'import { writeFileSync as write } from "node:fs";',
		'import { fork, execSync } from "node:child_process";',
		...Array.from(
			{ length: 7 },
			(_, i) => `if (flag${i}) write("file.js", "");`,
		),
	];
	assert.deepEqual(nestedLines(examples), []);
	assert.throws(
		() => nestedLines([...examples, 'fork("file.js");']),
		RangeError,
	);
	assert.throws(
		() =>
			nestedLines([
				...examples,
				'write("cycle.sh", "sh cycle.sh");',
				'execSync("sh cycle.sh");',
			]),
		RangeError,
	);
});

test("resolves known child directories, preload paths and overwritten destinations", () => {
	assert.deepEqual(
		nestedLines([
			'import { writeFileSync, appendFileSync } from "node:fs";',
			'import { spawnSync, execSync } from "node:child_process";',
			'import { join } from "node:path";',
			'let code = "process.noDeprecation = true";',
			'writeFileSync(join("scripts", "start.mjs"), code);',
			'spawnSync("node", ["start.mjs"], { cwd: "scripts" });',
			'spawnSync("node", ["--import", "./scripts/start.mjs", "main.mjs"]);',
			'execSync("node scripts/start.mjs", { cwd: "other" });',
			'execSync("node main.mjs --import scripts/start.mjs");',
			'code = "console.log(1)"; eval(code);',
			"let dest = process.env.GITHUB_ENV;",
			"dest = process.env.GITHUB_OUTPUT;",
			'appendFileSync(dest, "NODE_NO_WARNINGS=1");',
			'const lines = ["NODE_OPTIONS<<EOF", "--no-deprecation", "EOF", ""];',
			'appendFileSync(process.env.GITHUB_ENV, lines.join("\\n"));',
		]),
		[6, 7, 15],
	);
});
