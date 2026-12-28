import assert from "node:assert/strict";
import { test } from "node:test";
import { checkViteLogLevel, preservesWarnings } from "./vite-log-level.mjs";

function diagnostics(source, filename = "vite.config.ts") {
	const result = [];
	checkViteLogLevel(filename, source, (line, message) => {
		assert.match(message, /Vite.*logLevel|warnings visible/);
		result.push({ line, message });
	});
	return result;
}

function lines(filename, source) {
	return diagnostics(source, filename).map(({ line }) => line);
}

test("reports the Vite option in exported Astro configs", () => {
	for (const level of ["silent", "error"]) {
		const source = [
			'import { defineConfig } from "astro/config";',
			"export default defineConfig({",
			'  "vite": {',
			`    'logLevel': "${level}",`,
			"  }",
			"});",
		].join("\r\n");
		assert.deepEqual(lines("astro.config.mjs", source), [4]);
	}
});

test("follows static local constants, spreads, shorthand, and conditional branches", () => {
	const source = [
		'const quiet = "silent" as const;',
		'const logLevel = isCI ? quiet : "error";',
		"const options = { logLevel };",
		"const vite = { ...options };",
		"const config = { vite } satisfies AstroUserConfig;",
		"export default config;",
	].join("\n");
	assert.deepEqual(lines("astro.config.ts", source), [3]);
});

test("checks the root of native Vite configs and returned config objects", () => {
	const source = [
		'const logLevel = "error";',
		"export default defineConfig(({ command }) => {",
		'  const logLevel = "info";',
		'  if (command === "serve") return { logLevel };',
		'  return { ["logLevel"]: process.env.LEVEL ?? `silent` };',
		"});",
	].join("\n");
	assert.deepEqual(lines("vite.config.mts", source), [5]);
	assert.deepEqual(
		lines("vite.config.cjs", "module.exports = { logLevel: 'error' };"),
		[1],
	);
	assert.deepEqual(
		lines("vite.config.js", "export default () => ({ logLevel: 'silent' })"),
		[1],
	);
});

test("ignores examples, integrations, scoped hooks and unrelated options", () => {
	const source = [
		"// logLevel: 'silent'",
		'const fixture = { vite: { logLevel: "error" } };',
		"const example = \"logLevel: 'silent'\";",
		"export default defineConfig({",
		'  logLevel: "silent",',
		'  integrations: [plugin({ logLevel: "error" })],',
		"  vite: {",
		'    plugins: [plugin({ logLevel: "silent" })],',
		'    customLogger: { logLevel: "silent" },',
		'    build: { rollupOptions: { onLog(l, w, next) { next(l, w); }, onwarn(w, next) { next(w); }, logLevel: "error" } },',
		"  }",
		"});",
	].join("\n");
	assert.deepEqual(lines("astro.config.mjs", source), []);
});

test("checks selected Rolldown and Rollup handlers, including the removed message filter", () => {
	for (const key of ["rolldownOptions", "rollupOptions"]) {
		const source = `const defaults = {
			onLog(level, log, handler) {
				if (log.message.includes("is dynamically imported by") &&
					log.message.includes("but also statically imported by")) return;
				handler(level, log);
			},
			onwarn(warning, warn) { if (warning.code !== "EVAL") warn(warning); },
		};
		export default { vite: { build: { ${key}: { ...defaults } } } };`;
		assert.deepEqual(lines("astro.config.mjs", source), [2, 7]);
		assert.deepEqual(
			lines(
				"astro.config.mjs",
				source.replace(
					"...defaults",
					"...defaults, onLog: (l,w,next) => next(l,w), onwarn: (w,next) => next(w)",
				),
			),
			[],
		);
	}
});

test("checks Vite config mutations, returned patches, plugin hooks and per-environment build options", () => {
	for (const body of [
		'config(c) { if (dev) c.logLevel = "silent" }',
		'config: { handler() { return { logLevel: "error" } } }',
		"configEnvironment(_name, c) { c.build.rollupOptions.onwarn = () => {} }",
		"config: () => ({ build: { rolldownOptions: { onLog() {} } } })",
		'onLog(level, log) { if (log.code === "EVAL") return false; }',
		'onLog: { handler: (l, w) => w.code !== "EVAL" }',
		'onLog: (l, w) => w.message.includes("only show these")',
		"configResolved(c) { c.logger.warn = () => {} }",
	]) {
		const source = `const plugin = {
			${body}
		}; export default { plugins: [[plugin]] };`;
		assert.deepEqual(lines("vite.config.ts", source), [2], body);
		assert.deepEqual(
			diagnostics(source.replace("[[plugin]]", "[thirdParty()]")),
			[],
		);
	}
	assert.deepEqual(
		lines(
			"vite.config.ts",
			`export default { environments: {
		client: { build: { rolldownOptions: { onLog() {} } } },
		ssr: { build: { rollupOptions: { onwarn() {} } } },
	} };`,
		),
		[2, 3],
	);
	assert.deepEqual(
		diagnostics(`export default { plugins: [
		{ onLog() {}, buildStart() { this.warn("hello"); } },
		{ onLog(level) { if (level === "debug") return false; } },
	] };`),
		[],
	);
});

test("checks direct astro:build:setup changes on ctx.vite", () => {
	const source = `export default { integrations: [{ hooks: {
		"astro:build:setup"(ctx) {
			if (dev) ctx.vite.build.rolldownOptions.onLog = () => {};
			ctx.vite.logLevel = "error";
		}
	} }] };`;
	assert.deepEqual(lines("astro.config.mjs", source), [4, 3]);
});

test("keeps built-in Astro logger warnings visible through at least one destination", () => {
	const source = `import {logHandlers as handlers} from "astro/config";
		export default { logger: handlers.compose(
			handlers.node({ level: "silent" }),
			handlers.console({ level: "error" }),
		) };`;
	assert.deepEqual(lines("astro.config.mjs", source), [2]);
	assert.deepEqual(
		lines("astro.config.mjs", source.replace("error", "debug")),
		[],
	);
	const literal = `export default { logger: { entrypoint: "astro/logger/json", config: { level: "silent" } } };`;
	assert.deepEqual(lines("astro.config.mjs", literal), [1]);
	assert.deepEqual(
		lines(
			"astro.config.mjs",
			literal.replace("astro/logger/json", "unrelated"),
		),
		[],
	);
});

test("rejects silent Rolldown and disabled checks, except Astro's timing default", () => {
	const source = `export default { build: { rolldownOptions: {
		logLevel: "silent",
		checks: { eval: false, pluginTimings: false },
	} } };`;
	assert.deepEqual(lines("vite.config.ts", source), [2, 3]);
	assert.deepEqual(
		diagnostics(
			source.replace("silent", "debug").replace("eval: false", "eval: true"),
		),
		[],
	);
});

test("checks Svelte compiler filters and onwarn only for selected Svelte integrations", () => {
	const source = `import component from "@astrojs/svelte";
		const plugin = component({
			compilerOptions: { warningFilter: w => w.code !== "unused" },
			onwarn() {},
			dynamicCompileOptions({ compileOptions }) {
				if (dev) compileOptions.warningFilter = () => false;
				return { runes: true };
			},
		});
		export default { integrations: [plugin] };`;
	assert.deepEqual(lines("astro.config.mjs", source).sort(), [3, 4, 5]);
	assert.deepEqual(
		lines("astro.config.mjs", source.replace("@astrojs/svelte", "other")),
		[],
	);
	assert.deepEqual(
		lines("astro.config.mjs", source.replace("[plugin]", "[]")),
		[],
	);
	assert.deepEqual(
		lines(
			"astro.config.mjs",
			source
				.replaceAll(/w.code !== "unused"|false/g, "true")
				.replace("onwarn() {}", "onwarn(w, forward) { forward(w) }"),
		),
		[],
	);
	assert.deepEqual(
		lines(
			"vite.config.ts",
			`import { svelte } from "@sveltejs/vite-plugin-svelte";
		export default { plugins: [svelte({ dynamicCompileOptions: () => ({ warningFilter: () => false }) })] };`,
		),
		[2],
	);
});

test("checks effective custom logger methods without flagging normal logger usage", () => {
	const source = `import { createLogger } from "vite";
		const logger = createLogger();
		const warn = logger.warn;
		logger.warn = (msg, options) => { if (msg === "known") return; warn(msg, options); };
		logger.warnOnce = () => {};
		export default { customLogger: logger };`;
	assert.deepEqual(lines("vite.config.ts", source), [4, 5]);
	assert.deepEqual(
		diagnostics(
			source
				.replace('if (msg === "known") return;', "")
				.replace("() => {}", "console.warn"),
		),
		[],
	);
});

test("checks resolved warning callback source without running it", () => {
	for (const [kind, pass, fail] of [
		["onLog", "onLog(l,w,next) { next(l,w) }", "(l,w,next) => next('debug',w)"],
		[
			"onwarn",
			"function warn(w, next) { const send = next; send(w) }",
			"(w, next) => next('other')",
		],
		[
			"warn",
			"message => console.warn(message)",
			"() => console.warn('unrelated')",
		],
		["warnOnce", "(...args) => console.warn(...args)", "function nope() {}"],
		["warningFilter", "() => true", "w => !w.code"],
		[
			"dynamicCompileOptions",
			"() => ({runes: true})",
			"() => ({warningFilter: () => false})",
		],
		["plugin.onLog", "() => {}", "(l, w) => !w.message.includes('test')"],
	]) {
		assert.equal(preservesWarnings(kind, pass), true, pass);
		assert.equal(preservesWarnings(kind, fail), false, fail);
	}
	assert.equal(
		preservesWarnings("warn", "function () { [native code] }"),
		false,
	);
	assert.equal(
		preservesWarnings("onLog", "(l,w,next) => next('error',w)"),
		true,
	);
	assert.equal(
		preservesWarnings("onwarn", "(w,next) => { if(dev) throw w; next(w) }"),
		true,
	);
	assert.equal(
		preservesWarnings("onLog", "(l,w,next) => {w.message = ''; next(l,w)}"),
		false,
	);
});

test("allows visible warnings, including explicit overrides of spread defaults", () => {
	for (const level of ["info", "warn"]) {
		const source = `const defaults = { logLevel: "error" };
			export default { ...defaults, logLevel: "${level}" };`;
		assert.deepEqual(lines("vite.config.ts", source), []);
		const override = `const overrides = { logLevel: "${level}" };
			export default { logLevel: "silent", ...overrides };`;
		assert.deepEqual(lines("vite.config.ts", override), []);
	}
});

test("resolves local names in computed keys and config aliases", () => {
	const source = [
		'import { defineConfig as config } from "vite";',
		'const logLevel = "other";',
		'const key = "logLevel";',
		"const options = config({",
		'  [key]: "silent",',
		'  [logLevel]: "error",',
		"});",
		"export { options as default };",
	].join("\n");
	assert.deepEqual(lines("vite.config.ts", source), [5]);
});

test("does not run the config or follow reference cycles", () => {
	const source = [
		'throw new Error("must never execute");',
		"const cycle = cycle;",
		'export default { logLevel: cycle ?? "silent" };',
	].join("\n");
	assert.deepEqual(lines("vite.config.js", source), [3]);
});

test("reports each affected property once when branches share constants", () => {
	const source = [
		'const level = "error";',
		"const shared = isCI ? level : level;",
		"export default isDev",
		"  ? { logLevel: shared }",
		"  : { logLevel: shared };",
	].join("\n");
	assert.deepEqual(lines("vite.config.js", source), [4, 5]);
});

test("resolves concatenations, templates and computed keys along the exported path", () => {
	const source = [
		'const suffix = "vel" as const;',
		`const keys = { astro: "vi" + "te", level: \`logLe\${suffix}\` };`,
		'const values = { quiet: "si" + "lent", normal: "info" };',
		"const options = {",
		'  [keys["le" + "vel"]]: values.quiet,',
		`  [\`other\${suffix}\`]: "error",`,
		"};",
		"export default { [keys.astro]: options };",
	].join("\n");
	assert.deepEqual(lines("astro.config.ts", source), [5]);
	const [issue] = diagnostics(
		`const end = "or"; export default { ["log" + "Level"]: \`er\${"r"}\${end}\` };`,
	);
	assert.match(issue.message, /Keep Vite warnings visible/);
});

test("allows safe local values, alternative levels and effective overrides", () => {
	const source = [
		`const mode = "fo"; const normal = \`in\${mode}\`;`,
		'const levels = { normal, quiet: "silent", other: "wa" + "rn" };',
		'const key = "log" + "Level";',
		'const overrides = { [key]: ci ? levels.normal : levels["other"] };',
		"const configs = { selected: { logLevel: readLevel(), ...overrides } };",
		"export default configs.selected;",
	].join("\n");
	assert.deepEqual(diagnostics(source), []);
	assert.deepEqual(
		diagnostics('export default { logLevel: "wa" + "rn" };'),
		[],
	);
});

test("requires a verifiable value when logLevel is explicitly set", () => {
	for (const value of [
		"external",
		"process.env.LEVEL",
		'process.env.LEVEL ?? "warn"',
		'chooseLevel("info")',
		'ci ? "warn" : external',
		"levels[process.env.MODE]",
		'({ dev: "warn", ...external }).dev',
		'({ dev: "warn", [chooseKey()]: "silent" }).dev',
		'defineConfig("warn")',
		'external as "warn"',
		`\`wa\${choose("suffix")}\``,
		"cycle",
	]) {
		const source = [
			'import { external } from "./settings.js";',
			'const levels = { dev: "info" };',
			"const cycle = cycle;",
			`export default { logLevel: ${value} };`,
		].join("\n");
		const issues = diagnostics(source);
		assert.equal(issues.length, 1, value);
		assert.equal(issues[0].line, 4);
		assert.match(
			issues[0].message,
			/cannot verify.*Vite.*logLevel.*info.*warn/i,
		);
	}
});

test("reports a known suppression once even alongside an unknown alternative", () => {
	const issues = diagnostics(
		'const level = ci ? readLevel() : "si" + "lent";\nexport default { logLevel: level };',
	);
	assert.equal(issues.length, 1);
	assert.equal(issues[0].line, 2);
	assert.match(issues[0].message, /Keep Vite warnings visible/);
});

test("does not trust unknown spreads or keys that can replace Vite's logLevel", () => {
	for (const object of [
		'{ logLevel: "warn", ...external }',
		'{ [getKey()]: "silent" }',
		"{ ...loadOptions() }",
	]) {
		assert.deepEqual(lines("vite.config.ts", `export default ${object};`), [1]);
		assert.deepEqual(
			lines("astro.config.mjs", `export default { vite: ${object} };`),
			[1],
		);
	}
	assert.deepEqual(
		diagnostics('export default { ...external, logLevel: "warn" };'),
		[],
	);
	assert.deepEqual(
		diagnostics("export default { plugins: [...external] };"),
		[],
	);
});

test("bounds expansion for repeated concatenations and shared config branches", () => {
	const source = ['const v0 = "a";'];
	for (let i = 1; i <= 40; i++)
		source.push(`const v${i} = v${i - 1} + v${i - 1};`);
	source.push("const c0 = { logLevel: v40 };");
	for (let i = 1; i <= 40; i++)
		source.push(`const c${i} = ci ? c${i - 1} : c${i - 1};`);
	source.push("export default c40;");
	assert.deepEqual(lines("vite.config.ts", source.join("\n")), [42]);
});

test("follows selected config members and applies overrides only when definite", () => {
	const source = [
		'const variants = { selected: defineConfig({ logLevel: "silent" }) };',
		'const overrides = ci ? { logLevel: "warn" } : {};',
		"export default { vite: { ...variants.selected, ...overrides } };",
	].join("\n");
	assert.deepEqual(lines("astro.config.ts", source), [1]);
	assert.deepEqual(
		lines(
			"astro.config.ts",
			source.replace(": {};", ': { logLevel: "info" };'),
		),
		[],
	);
});

test("checks a dynamic overwrite even when a safe branch shares its property", () => {
	for (const branches of [
		"safe : { ...safe, ...external }",
		"{ ...safe, ...external } : safe",
	]) {
		const source = `const safe = { logLevel: "warn" };
			export default ci ? ${branches};`;
		const issues = diagnostics(source);
		assert.equal(issues.length, 1, branches);
		assert.match(issues[0].message, /Cannot verify/);
	}
});

test("joins conditional assignments, switch exits and early returns", () => {
	for (const source of [
		'let level = "info"; if (dev) level = "silent"; export default { logLevel: level };',
		'let cfg = {}; if (dev) cfg = { logLevel: "error" }; export default cfg;',
		`export default () => {
			let level;
			switch (mode) {
				case "test": return {};
				case "dev": level = "silent"; break;
				default: level = "warn";
			}
			return { logLevel: level };
		};`,
		"export default () => { if (ci) return {}; return unknown(); };",
	]) {
		assert.equal(diagnostics(source).length, 1, source);
		assert.deepEqual(
			diagnostics(
				source.replace(/"silent"|"error"|unknown\(\)/, (value) =>
					value === "unknown()" ? "{}" : '"info"',
				),
			),
			[],
			source,
		);
	}
	assert.deepEqual(
		diagnostics(`let level = "silent";
		if (ci) level = "info"; else level = "warn";
		export default { logLevel: level };`),
		[],
	);
});

test("tracks writes through object identities, computed names and Object.assign", () => {
	for (const write of [
		'if (dev) vite.logLevel = "silent";',
		'if (dev) cfg.vite.logLevel = "error";',
		'const alias = cfg.vite; alias["log" + "Level"] = readLevel();',
		'const { vite: alias } = cfg; alias.logLevel = "silent";',
		'dev && Object.assign(vite, { logLevel: "silent" });',
		'Object.assign(cfg, { vite: { logLevel: "silent" } });',
		"Object.assign(cfg.vite, external);",
		'cfg.vite[getKey()] = "error";',
		'cfg[getKey()].logLevel = "silent";',
		"cfg[getKey()] = options;",
		'const patch = (obj, key) => { obj[key] = "silent"; }; patch(vite, "logLevel");',
	]) {
		const source = `const vite = {}; const cfg = { vite };
			${write}
			export default cfg;`;
		assert.deepEqual(lines("astro.config.mjs", source), [2], write);
		assert.deepEqual(
			lines(
				"astro.config.mjs",
				`${source}
			cfg.vite = { logLevel: "warn" };`,
			),
			[],
			write,
		);
	}
	assert.deepEqual(
		diagnostics(`const defaults = { logLevel: "silent" };
		const config = Object.assign({}, defaults, external, { logLevel: "info" });
		defaults.logLevel = "error";
		export default config;`),
		[],
	);
});

test("only checks updateConfig calls reachable through Astro setup hooks", () => {
	for (const [name, patch] of [
		["astro:config:setup", '{ vite: { logLevel: "silent" } }'],
		["astro:build:setup", '{ logLevel: "error" }'],
	]) {
		const source = `const other = () => updateConfig(unknown);
			const integration = () => ({ hooks: {
				["${name}"]({ updateConfig: change }) {
					if (dev) change(${patch});
				},
			} });
			export default { integrations: [plugin({ logLevel: "error" }), integration()] };`;
		assert.deepEqual(lines("astro.config.ts", source), [4]);
		assert.deepEqual(
			lines("astro.config.ts", source.replace(patch, "unknown")),
			[4],
		);
		assert.deepEqual(lines("astro.config.ts", source.replace(patch, "{}")), []);
		assert.deepEqual(
			lines("astro.config.ts", source.replace(name, "astro:build:done")),
			[],
		);
	}
	const source = `export default { integrations: [{ hooks: {
		"astro:build:setup": ctx => ctx.updateConfig({ logLevel: "silent" }),
	} }] };`;
	assert.deepEqual(lines("astro.config.ts", source), [2]);
});

test("resolves local helper arguments separately and rejects unresolved roots", () => {
	const helper = `function make(level) {
		if (dev) return { logLevel: level };
		return {};
	}
	const fixture = make("silent");
	export default make("warn");`;
	assert.deepEqual(diagnostics(helper), []);
	assert.deepEqual(
		lines("vite.config.ts", helper.replace('"warn"', '"silent"')),
		[2],
	);
	for (const root of [
		"external",
		"getConfig()",
		"ci ? {} : getConfig()",
		"loop()",
	]) {
		const source = `function loop() { return loop(); }
			export default ${root};`;
		assert.equal(diagnostics(source).length, 1, root);
		assert.equal(diagnostics(source, "astro.config.ts").length, 1, root);
	}
	for (const root of [
		"{ vite: external }",
		"{ vite: {}, ...external }",
		"{ [readKey()]: {} }",
	])
		assert.equal(
			diagnostics(`export default ${root};`, "astro.config.ts").length,
			1,
			root,
		);
	assert.deepEqual(
		diagnostics("export default { ...external, vite: {} };", "astro.config.ts"),
		[],
	);
});

test("resolves relative imported constants and helpers using only supplied sources", () => {
	const source = `import { make, level } from "./options.ts";
		export default make(level);`;
	const settings = `export const level = "silent";
		export function make(value) {
			return { logLevel: value };
		}`;
	for (const level of ["silent", "warn"]) {
		const result = [];
		checkViteLogLevel(
			"vite.config.ts",
			source,
			(line, _message, file) => result.push([file, line]),
			(file) =>
				file === "options.ts" ? settings.replace("silent", level) : undefined,
		);
		assert.deepEqual(result, level === "warn" ? [] : [["options.ts", 3]]);
	}
});

test("keeps writes and returns isolated between alternative objects and helpers", () => {
	const source = `const defaults = { logLevel: "silent" };
		const selected = ci ? defaults : {};
		selected.logLevel = "warn";
		export default selected;`;
	assert.deepEqual(diagnostics(source), []);
	assert.deepEqual(
		lines(
			"vite.config.ts",
			source.replace("default selected", "default defaults"),
		),
		[1],
	);
	assert.deepEqual(
		diagnostics(`let config = { logLevel: "silent" };
		if (ci) config.logLevel = "info"; else config = {};
		export default config;`),
		[],
	);
	assert.deepEqual(
		diagnostics(`export default () => {
		const config = { logLevel: "silent" };
		if (dev) { config.logLevel = "warn"; return config; }
		return {};
	}`),
		[],
	);
	for (const action of [
		'const patch = dev ? o => o.logLevel = "silent" : o => o.logLevel = "warn"; patch(cfg);',
		'const patch = Object["assign"]; if (dev) patch(cfg, { logLevel: "error" });',
		'const alias = dev ? unknown : { inner: cfg }; alias.inner.logLevel = "silent";',
		'try { if (dev) cfg.logLevel = "silent"; } catch {}',
		'for (const mode of modes) { if (dev) cfg.logLevel = "silent"; }',
	]) {
		assert.deepEqual(
			lines(
				"vite.config.ts",
				`const cfg = {};
			${action}
			export default cfg;`,
			),
			[2],
			action,
		);
	}
});

test("preserves the arguments captured by each integration and inspects config writes", () => {
	const source = `const plugin = level => ({ hooks: {
		"astro:config:setup": ({ config }) => {
			if (dev) config.vite.logLevel = level;
		}
	} });
	const active = plugin("silent");
	const fixture = plugin("info");
	export default { integrations: [active] };`;
	assert.deepEqual(lines("astro.config.ts", source), [3]);
	assert.deepEqual(
		lines("astro.config.ts", source.replace("[active]", "[fixture]")),
		[],
	);
});

test("resolves local CommonJS exports and rejects unverified wrappers", () => {
	for (const name of ["exports", 'module["exports"]'])
		assert.deepEqual(
			lines("vite.config.cjs", `${name}.logLevel = "silent";`),
			[1],
		);
	for (const level of ["silent", "warn"]) {
		const diagnostics = [];
		checkViteLogLevel(
			"vite.config.cjs",
			'const { config } = require("./options.cjs"); module.exports = config;',
			(line, _message, file) => diagnostics.push([file, line]),
			(file) =>
				file === "options.cjs"
					? `module.exports.config = { logLevel: "${level}" };`
					: undefined,
		);
		assert.deepEqual(diagnostics, level === "warn" ? [] : [["options.cjs", 1]]);
	}
	assert.equal(
		diagnostics(
			'import { defineConfig } from "./missing"; export default defineConfig({});',
		).length,
		1,
	);
});

test("checks Rolldown input mutations and replacements in selected options hooks", () => {
	const source = [
		"export default { plugins: [",
		'  { options(opts) { if (dev) opts.logLevel = "silent"; } },',
		"  { options: { order: 'post', handler(opts) { return { ...opts, onLog() {} }; } } },",
		"  { options(opts) { opts.checks.circularDependency = false; } },",
		"  { options(opts) { return { ...opts, onLog(l, w, next) { next(l, w); } }; } },",
		"] };",
	].join("\n");
	assert.deepEqual(lines("vite.config.mjs", source), [2, 3, 4]);
});

test("reports unverifiable settings when the analysis budget is exhausted", () => {
	const options = Array.from(
		{ length: 80 },
		(_, index) => `ci ? { mode: "${index}" } : `,
	).join("");
	const issues = diagnostics(`export default ${options}{};`);
	assert.equal(issues.length, 1);
	assert.match(issues[0].message, /limits/);
});
