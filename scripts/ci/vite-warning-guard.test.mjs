import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { warningIntegration } from "./vite-warning-guard.mjs";

async function setup(vite = {}) {
	const { hooks } = warningIntegration();
	await hooks["astro:config:done"]({ config: { vite } });
	let guard;
	let capture;
	const logger = { warn() {}, warnOnce() {} };
	await hooks["astro:build:setup"]({
		vite: { customLogger: logger },
		updateConfig({ plugins }) {
			[capture, guard] = plugins;
		},
	});
	const environment = (overrides = {}, plugins = []) => ({
		config: { logLevel: "info", ...overrides },
		getTopLevelConfig: () => ({ logger }),
		plugins,
	});
	return {
		capture,
		guard,
		logger,
		environment,
		done: hooks["astro:build:done"],
	};
}

test("inspects every resolved environment before bundling, leaving Astro's own defaults alone", async () => {
	const { guard, environment, done } = await setup();
	assert.equal(guard.apply, "build");
	assert.equal(typeof guard.buildApp, "function");
	assert.throws(done, /did not run/);
	const client = environment({
		build: { rolldownOptions: { checks: { pluginTimings: false } } },
	});
	const builder = { environments: { client, ssr: environment() } };
	await guard.buildApp(builder);
	done();
	for (const logLevel of ["error", "silent"]) {
		builder.environments.ssr.config.logLevel = logLevel;
		await assert.rejects(guard.buildApp(builder), /logLevel/);
	}
});

test("checks active handlers without executing them and accepts genuine forwarding", async () => {
	const { guard, environment, logger } = await setup();
	const probe = (config, plugins) =>
		guard.buildApp({ environments: { client: environment(config, plugins) } });
	let called = false;
	const onLog = (level, log, next) => {
		called = true;
		if (log.code === "PRIVATE_MARKER") return;
		next(level, log);
	};
	for (const options of [
		{ onLog },
		{ onwarn() {} },
		{ logLevel: "silent" },
		{ checks: { circularDependency: false } },
	]) {
		await assert.rejects(
			probe({ build: { rolldownOptions: options } }),
			(error) =>
				/Rolldown/.test(error.message) &&
				!error.message.includes("PRIVATE_MARKER"),
		);
	}
	assert.equal(called, false);
	await probe(
		{
			build: {
				rolldownOptions: { onLog: (level, log, next) => next(level, log) },
			},
		},
		[{ onLog() {} }],
	);
	await assert.rejects(
		probe({}, [{ onLog: { handler: () => false } }]),
		/onLog/,
	);
	logger.warn = () => {};
	await assert.rejects(probe({}), /warn/);
	await assert.rejects(setup({ customLogger: { warnOnce() {} } }), /warnOnce/);
});

test("checks Svelte filters including the effective options of each real compilation", async () => {
	const { guard, environment } = await setup();
	const probe = (options) =>
		guard.buildApp({
			environments: {
				client: environment({}, [
					{ name: "vite-plugin-svelte:config", api: { options } },
				]),
			},
		});
	await assert.rejects(probe({ onwarn() {} }), /onwarn/);
	await assert.rejects(
		probe({ compilerOptions: { warningFilter: () => false } }),
		/warningFilter/,
	);
	const generated = { warningFilter: () => false };
	let calls = 0;
	const options = {
		onwarn: (warning, next) => next(warning),
		dynamicCompileOptions({ filename }) {
			calls++;
			return filename === "target.svelte" ? generated : { runes: true };
		},
	};
	await probe(options);
	assert.equal(calls, 0);
	const compile = (filename) =>
		options.dynamicCompileOptions({ filename, compileOptions: {} });
	assert.deepEqual(await compile("valid.svelte"), { runes: true });
	await assert.rejects(compile("target.svelte"), /warningFilter/);
	assert.equal(calls, 2);
});

test("Rolldown options are checked after plugins replace the input of a single environment", async () => {
	const { guard, capture } = await setup();
	const first = { environment: {} };
	const second = { environment: {} };
	const input = { onLog() {}, checks: { pluginTimings: false } };
	assert.equal(capture.options.order, "pre");
	assert.equal(guard.options.order, "post");
	capture.options.handler.call(first, input);
	capture.options.handler.call(second, { onLog() {} });
	const verify = (opts) => guard.options.handler.call(first, opts);
	verify(input);
	verify({
		...input,
		onLog(level, log, next) {
			next(level, log);
		},
	});
	assert.throws(() => verify({ ...input, logLevel: "silent" }), /Rolldown/);
	assert.throws(() => verify({ ...input, onLog() {} }), /onLog/);
	assert.throws(() => guard.options.handler.call(second, input), /onLog/);
});

test("a late plugin cannot silence an individual environment logger", async () => {
	const { guard, capture, environment } = await setup();
	const client = environment();
	client.logger = { warn() {}, warnOnce() {} };
	const builder = { environments: { client } };
	capture.buildApp.handler(builder);
	await guard.buildApp(builder);
	client.logger.warn = () => {};
	await assert.rejects(guard.buildApp(builder), /Vite logger warn/);
});

test("Vite reports a real build warning and rejects later plugin changes before emitting files", async (t) => {
	const root = mkdtempSync(join(tmpdir(), "vite-warning-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const fromAstro = createRequire(import.meta.resolve("astro/package.json"));
	const { createBuilder } = await import(
		pathToFileURL(fromAstro.resolve("vite")).href
	);

	async function build(plugin) {
		const messages = [];
		const logger = {
			info() {},
			error() {},
			warnOnce() {},
			warn(message) {
				messages.push(message);
			},
		};
		const { hooks } = warningIntegration();
		const vite = {
			root,
			configFile: false,
			envDir: false,
			publicDir: false,
			devtools: false,
			logLevel: "info",
			customLogger: logger,
			build: { write: false, rolldownOptions: { input: "virtual:case" } },
			plugins: [
				{
					name: "warning-probe",
					resolveId(id) {
						if (id === "virtual:case") return "\0virtual:case";
					},
					load(id) {
						if (id === "\0virtual:case") return "export default 1";
					},
					buildStart() {
						this.warn("expected warning");
					},
				},
				{ name: "test-plugin", ...plugin },
			],
		};
		hooks["astro:build:setup"]({
			vite,
			updateConfig({ plugins }) {
				vite.plugins.push(...plugins);
			},
		});
		const builder = await createBuilder(vite);
		await builder.buildApp();
		hooks["astro:build:done"]();
		return messages;
	}
	const warnings = await build({
		configEnvironment() {
			return {
				build: {
					rolldownOptions: {
						onLog(level, log, next) {
							next(level, log);
						},
					},
				},
			};
		},
	});
	assert.ok(warnings.some((message) => message.includes("expected warning")));
	await assert.rejects(
		build({
			async configResolved(config) {
				await Promise.resolve();
				config.logLevel = "silent";
			},
		}),
		/logLevel/,
	);
	await assert.rejects(
		build({
			options(input) {
				return { ...input, onLog() {} };
			},
		}),
		/Rolldown onLog/,
	);
});

test("Svelte monitoring never triggers arbitrary option getters", async () => {
	const { guard, environment } = await setup();
	let invoked = false;
	const options = {
		dynamicCompileOptions() {
			return {
				get runes() {
					invoked = true;
					return true;
				},
			};
		},
	};
	const client = environment({}, [
		{ name: "vite-plugin-svelte:config", api: { options } },
	]);
	await guard.buildApp({ environments: { client } });
	const compile = () => options.dynamicCompileOptions({ compileOptions: {} });
	await compile();
	assert.equal(invoked, false);
	await assert.rejects(
		options.dynamicCompileOptions({
			compileOptions: {
				get warningFilter() {
					invoked = true;
					return () => false;
				},
			},
		}),
		/accessor/,
	);
	assert.equal(invoked, false);
});
