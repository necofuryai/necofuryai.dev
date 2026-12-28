import assert from "node:assert/strict";
import { test } from "node:test";
import { checkViteLogLevel } from "./vite-log-level.mjs";

function diagnostics(source, filename = "vite.config.ts") {
	const result = [];
	checkViteLogLevel(filename, source, (line, message) => {
		assert.match(message, /Vite/);
		assert.match(message, /logLevel/);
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
		'    build: { rollupOptions: { onLog() {}, onwarn() {}, logLevel: "error" } },',
		"  }",
		"});",
	].join("\n");
	assert.deepEqual(lines("astro.config.mjs", source), []);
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
