import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

// Cloudflare Workers Static Assets の配信設定 (wrangler.jsonc と public/_headers) は
// Astro のビルドやローカルの pnpm preview では検証されない。workers.dev からの重複配信、
// 404 のソフト 404 化、末尾スラッシュの不一致、意図しない X-Robots-Tag による検索除外、
// HSTS の欠落を防ぐため、設定ファイルの不変条件をここで固定する。
const root = new URL("../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

function readWranglerConfig() {
	const { config, error } = ts.parseConfigFileTextToJson(
		"wrangler.jsonc",
		read("wrangler.jsonc"),
	);
	assert.equal(error, undefined, "wrangler.jsonc must be valid JSONC");
	assert.ok(
		config && typeof config === "object",
		"wrangler.jsonc must parse to an object",
	);
	return config;
}

function parseHeadersFile(source) {
	const rules = new Map();
	let currentPath = null;
	for (const rawLine of source.split(/\r?\n/)) {
		const trimmed = rawLine.trim();
		if (trimmed === "" || trimmed.startsWith("#")) continue;
		if (/^\s/.test(rawLine)) {
			assert.notEqual(
				currentPath,
				null,
				`header line without a path block: ${trimmed}`,
			);
			if (trimmed.startsWith("!")) continue;
			const separator = trimmed.indexOf(":");
			assert.ok(separator > 0, `malformed header line: ${trimmed}`);
			rules.get(currentPath).push({
				name: trimmed.slice(0, separator).trim(),
				value: trimmed.slice(separator + 1).trim(),
			});
		} else {
			currentPath = trimmed;
			if (!rules.has(currentPath)) {
				rules.set(currentPath, []);
			}
		}
	}
	return rules;
}

test("wrangler.jsonc disables workers.dev and aligns static asset routing with canonical URLs", () => {
	const config = readWranglerConfig();
	assert.equal(
		config.workers_dev,
		false,
		"workers_dev must stay false so *.workers.dev does not mirror the custom domain",
	);
	assert.equal(
		config.assets?.not_found_handling,
		"404-page",
		"missing paths must serve 404.html with HTTP 404",
	);
	assert.equal(
		config.assets?.html_handling,
		"force-trailing-slash",
		"HTML paths must normalize to trailing slashes to match Astro's trailingSlash: always",
	);
});

test("production routes both reaction APIs through the Worker only on the custom domain", () => {
	const config = readWranglerConfig();
	assert.equal(config.main, "./worker/index.ts");
	assert.equal(config.preview_urls, false);
	assert.deepEqual(config.routes, [
		{ pattern: "necofuryai.dev", custom_domain: true },
	]);
	assert.equal(config.assets.directory, "./dist/");
	assert.equal(config.assets.binding, "ASSETS");
	assert.deepEqual(config.assets.run_worker_first, [
		"/api/bits",
		"/api/bits/*",
		"/api/posts",
		"/api/posts/*",
	]);
	assert.equal(config.observability.logs.invocation_logs, false);
});

test("local and production use the same reaction APIs with isolated databases and rate limits", () => {
	const config = readWranglerConfig();
	const local = config.env.local;
	assert.equal(local.main, config.main);
	assert.deepEqual(local.routes, []);
	assert.equal(local.workers_dev, false);
	assert.equal(local.preview_urls, false);
	assert.deepEqual(local.assets, config.assets);
	const namespaces = new Set();
	for (const env of [config, local]) {
		assert.equal(env.d1_databases.length, 1);
		const [db] = env.d1_databases;
		assert.equal(db.binding, "REACTIONS_DB");
		assert.equal(db.migrations_dir, "./migrations");
		assert.equal(db.remote ?? false, false);
		assert.deepEqual(
			env.ratelimits.map(({ name, simple }) => ({ name, simple })),
			[
				{ name: "REACTION_WRITES", simple: { limit: 30, period: 60 } },
				{ name: "REACTION_READS", simple: { limit: 120, period: 60 } },
			],
		);
		for (const rate of env.ratelimits) {
			assert.match(rate.namespace_id, /^\d+$/);
			namespaces.add(rate.namespace_id);
		}
	}
	assert.equal(namespaces.size, 4);
	const [productionDb] = config.d1_databases;
	const [localDb] = local.d1_databases;
	assert.equal(productionDb.database_name, "necofuryai-dev-bits-reactions");
	assert.match(
		productionDb.database_id,
		/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/,
	);
	assert.notEqual(productionDb.database_id, localDb.database_id);
	assert.notEqual(productionDb.preview_database_id, productionDb.database_id);
	assert.equal(localDb.database_name, "bits-reactions-local");
	assert.equal(localDb.database_id, "00000000-0000-0000-0000-000000000000");
});

test("public/_headers keeps security headers on all assets and cache rules on hashed files", () => {
	const rules = parseHeadersFile(read("public/_headers"));
	function values(path, header) {
		return (rules.get(path) ?? [])
			.filter(({ name }) => name.toLowerCase() === header)
			.map(({ value }) => value);
	}
	for (const [header, value] of [
		["x-content-type-options", "nosniff"],
		["x-frame-options", "DENY"],
		[
			"content-security-policy",
			"base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'",
		],
		["referrer-policy", "strict-origin-when-cross-origin"],
		["permissions-policy", "camera=(), microphone=(), geolocation=()"],
	]) {
		assert.deepEqual(values("/*", header), [value], header);
	}
	for (const path of [
		"/_astro/*",
		"/pagefind/index/*",
		"/pagefind/fragment/*",
	]) {
		assert.deepEqual(values(path, "cache-control"), [
			"public, max-age=31536000, immutable",
		]);
	}
	for (const path of ["/*", "/pagefind/*", "/pagefind/pagefind.js"]) {
		assert.doesNotMatch(values(path, "cache-control").join(","), /immutable/i);
	}
});

test("public/_headers sets HSTS site-wide and emits no X-Robots-Tag", () => {
	const rules = parseHeadersFile(read("public/_headers"));
	const rootHeaders = rules.get("/*") ?? [];
	const hstsHeaders = rootHeaders.filter(
		(header) => header.name.toLowerCase() === "strict-transport-security",
	);
	assert.equal(
		hstsHeaders.length,
		1,
		"/* must declare exactly one Strict-Transport-Security header",
	);
	assert.equal(hstsHeaders[0].value, "max-age=31536000; includeSubDomains");

	const robotsHeaders = [...rules.entries()].flatMap(([path, headers]) =>
		headers
			.filter((header) => header.name.toLowerCase() === "x-robots-tag")
			.map((header) => `${path}: ${header.name}: ${header.value}`),
	);
	assert.deepEqual(
		robotsHeaders,
		[],
		"public/_headers must not emit X-Robots-Tag headers that could block indexing",
	);

	const contentSignalHeaders = rootHeaders.filter(
		(header) => header.name.toLowerCase() === "content-signal",
	);
	assert.equal(
		contentSignalHeaders.length,
		1,
		"/* must declare exactly one Content-Signal header",
	);
	for (const directive of ["search=yes", "ai-input=yes", "ai-train=yes"]) {
		assert.match(
			contentSignalHeaders[0].value,
			new RegExp(`(?:^|,\\s*)${directive}(?:\\s*,|$)`),
			`Content-Signal header must allow ${directive}`,
		);
	}
});

test("src/pages/robots.txt.ts declares Content-Signal allowing search, AI input, and AI training", () => {
	const source = read("src/pages/robots.txt.ts");
	assert.match(
		source,
		/^Content-Signal:\s*search=yes,\s*ai-input=yes,\s*ai-train=yes$/m,
		"robots.txt.ts must declare Content-Signal allowing search, ai-input, and ai-train",
	);
});
