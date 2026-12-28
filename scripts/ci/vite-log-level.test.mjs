import assert from "node:assert/strict";
import { test } from "node:test";
import { checkViteLogLevel } from "./vite-log-level.mjs";

function lines(filename, source) {
	const result = [];
	checkViteLogLevel(filename, source, (line, message) => {
		assert.match(message, /Vite/);
		assert.match(message, /logLevel/);
		result.push(line);
	});
	return result;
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
