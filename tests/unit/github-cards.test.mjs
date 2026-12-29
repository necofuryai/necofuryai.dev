import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import remarkDirective from "remark-directive";
import remarkMath from "remark-math";
import remarkSectionize from "remark-sectionize";
import { parseDirectiveNode } from "../../src/plugins/remark-directive-rehype.js";
import {
	parseGitHubDirective,
	splitGitHubCards,
} from "../../src/utils/markdown/github-card.ts";
import {
	canFetchGitHubCards,
	createGitHubCardLoader,
} from "../../src/utils/markdown/github-card-metadata.ts";

const processor = await createMarkdownProcessor({
	syntaxHighlight: false,
	remarkPlugins: [
		remarkMath,
		remarkDirective,
		remarkSectionize,
		parseDirectiveNode,
	],
});
const card = '::github{repo="Acme/Example"}';
const example = {
	full_name: "Acme/Example",
	private: false,
	language: "TypeScript",
	description: "A project",
	stargazers_count: 1234,
	forks_count: 0,
	license: { spdx_id: "MIT" },
};
const day = 24 * 60 * 60 * 1000;

function fixture(t) {
	const cacheDir = mkdtempSync(join(tmpdir(), "github-cards-"));
	t.after(() => rmSync(cacheDir, { recursive: true, force: true }));
	return (request, time = 0) =>
		createGitHubCardLoader({ cacheDir, request, now: () => time });
}

test("remark records only real leaf directives and preserves surrounding and repeated markup", async () => {
	const raw = "<github-card>Acme/Example</github-card>";
	const source = [
		"## Intro",
		raw,
		card,
		"Between",
		`> ${card}`,
		"~~~md\n::github{repo=ignore/code}\n~~~",
		"$$\n::github{repo=ignore/math}\n$$",
		"`::github{repo=ignore/inline}`",
		"<!-- ::github{repo=ignore/comment} -->",
		'<github-card data-card="0">ignore/raw</github-card>',
		"::github{repo=ignore/extra id=x}",
		"After",
	].join("\n\n");
	const { code, metadata } = await processor.render(source, {
		frontmatter: { githubRepos: ["ignore/injected"] },
	});
	assert.deepEqual(metadata.frontmatter.githubRepos, [
		"Acme/Example",
		"Acme/Example",
	]);
	const parts = splitGitHubCards(code, metadata.frontmatter.githubRepos);
	assert.equal(parts.length, 5);
	assert.ok(parts[0].includes(raw));
	assert.deepEqual(parts[1], { repo: "Acme/Example" });
	assert.match(parts[2], /Between.*<blockquote>/s);
	assert.deepEqual(parts[3], parts[1]);
	assert.match(parts[4], /<\/blockquote>.*ignore\/code.*After/s);
	assert.doesNotMatch(code, /api\.github\.com|<script|fetch-waiting/);
});

test("draft content has a plain link and cannot provide repositories for a lookup", async () => {
	const { code, metadata } = await processor.render(card, {
		frontmatter: { draft: true },
	});
	assert.deepEqual(metadata.frontmatter.githubRepos, []);
	assert.equal(
		code,
		'<a href="https://github.com/Acme/Example">Acme/Example</a>',
	);
	assert.equal(
		parseGitHubDirective("::github{repo='Acme/.github'}"),
		"Acme/.github",
	);
});

test("only main Workers Builds and explicitly enabled local builds request metadata", () => {
	assert.ok(
		canFetchGitHubCards({ WORKERS_CI: "1", WORKERS_CI_BRANCH: "main" }),
	);
	assert.ok(canFetchGitHubCards({ GITHUB_CARDS_FETCH: "1" }));
	for (const env of [
		{},
		{ CI: "true", GITHUB_CARDS_FETCH: "1" },
		{ WORKERS_CI: "1" },
		{ WORKERS_CI: "1", WORKERS_CI_BRANCH: "preview", GITHUB_CARDS_FETCH: "1" },
	])
		assert.equal(canFetchGitHubCards(env), false);
});

test("only validated repository paths are requested, anonymously and once per build", async (t) => {
	const requests = [];
	const build = fixture(t);
	const load = build(async (url, options) => {
		requests.push({ url, options });
		return Response.json({
			...example,
			owner: { avatar_url: "unused" },
			extra: "unused",
		});
	});
	for (const path of [
		"owner/..",
		"a/b/c",
		"https://example.org/repo",
		"a/b?c",
		"owner/%2f",
		null,
	]) {
		assert.equal(await load(path), null);
	}
	const [first, second] = await Promise.all([
		load("Acme/Example"),
		load("acme/example"),
	]);
	assert.deepEqual(first, example);
	assert.equal(second, first);
	assert.equal(requests.length, 1);
	const [{ url, options }] = requests;
	assert.equal(url, "https://api.github.com/repos/acme/example");
	assert.equal(options.redirect, "error");
	assert.ok(options.signal instanceof AbortSignal);
	assert.equal(new Headers(options.headers).has("authorization"), false);
});

test("fresh cache skips the network, stale snapshots expire and are never extended by a failed build", async (t) => {
	const warnings = t.mock.method(console, "warn", () => {});
	const build = fixture(t);
	let calls = 0;
	const fetchRepo = async () => {
		calls++;
		if (calls > 1) return new Response(null, { status: 503 });
		return Response.json(example);
	};
	for (const time of [0, day - 1])
		assert.deepEqual(await build(fetchRepo, time)("acme/example"), example);
	assert.equal(calls, 1);
	assert.deepEqual(await build(fetchRepo, day)("Acme/Example"), example);
	assert.equal(calls, 2);
	assert.equal(await build(fetchRepo, day * 7)("Acme/Example"), null);
	assert.match(warnings.mock.calls[0].arguments[0], /cached metadata/);
	assert.match(warnings.mock.calls[1].arguments[0], /using a link/);
	const updated = {
		...example,
		stargazers_count: 5000,
		license: null,
		description: null,
	};
	assert.deepEqual(
		await build(async () => Response.json(updated), 8 * day)("acme/example"),
		updated,
	);
});

test("a missing, private or mismatched repository invalidates its previous public metadata", async (t) => {
	const warnings = t.mock.method(console, "warn", () => {});
	for (const response of [
		new Response(null, { status: 404 }),
		new Response(null, { status: 410 }),
		Response.json({ ...example, private: true }),
		Response.json({ ...example, full_name: "another/repo" }),
	]) {
		const build = fixture(t);
		const key = "acme/example";
		await build(async () => Response.json(example))(key);
		assert.equal(await build(async () => response, day)(key), null);
		assert.equal(
			await build(
				async () => new Response(null, { status: 503 }),
				day * 2,
			)(key),
			null,
		);
	}
	assert.ok(
		warnings.mock.calls.every((call) => /using a link/.test(call.arguments[0])),
	);
});

test("rate limits stop queued requests while other cached cards remain available", async (t) => {
	const warnings = t.mock.method(console, "warn", () => {});
	for (const status of [403, 429]) {
		const build = fixture(t);
		await build(async () => Response.json(example))("acme/example");
		let calls = 0;
		const load = build(async () => {
			calls++;
			return new Response(null, { status });
		}, 2 * day);
		const result = await Promise.all([
			load("org/one"),
			load("org/two"),
			load("acme/example"),
		]);
		assert.deepEqual(result, [null, null, example]);
		assert.equal(calls, 1);
	}
	assert.equal(warnings.mock.callCount(), 2);
});

test("the last available response is displayed without spending another request", async (t) => {
	const request = t.mock.fn(async () =>
		Response.json(example, {
			headers: { "x-ratelimit-remaining": "0" },
		}),
	);
	const load = fixture(t)(request);
	const results = await Promise.all([
		load("acme/example"),
		load("org/another"),
	]);
	assert.deepEqual(results, [example, null]);
	assert.equal(request.mock.callCount(), 1);
});

test("a timeout stops the build queue and returns links for the remaining cards", async (t) => {
	const warnings = t.mock.method(console, "warn", () => {});
	const timer = t.mock.method(AbortSignal, "timeout", () =>
		AbortSignal.abort(),
	);
	const request = t.mock.fn(async (_url, options) => {
		options.signal.throwIfAborted();
		return Response.json(example);
	});
	const load = fixture(t)(request);
	assert.deepEqual(
		await Promise.all([load("acme/example"), load("org/another")]),
		[null, null],
	);
	assert.equal(timer.mock.calls[0].arguments[0], 4000);
	assert.equal(request.mock.callCount(), 1);
	assert.equal(warnings.mock.callCount(), 1);
});

test("bad cache files, malformed responses and network errors leave usable fallbacks", async (t) => {
	const warnings = t.mock.method(console, "warn", () => {});
	const dir = mkdtempSync(join(tmpdir(), "github-card-invalid-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const key = "acme/example";
	const load = (request) =>
		createGitHubCardLoader({ request, cacheDir: dir })(key);
	await load(async () => Response.json(example));
	const file = join(dir, "acme", "example.json");
	writeFileSync(file, "{");
	assert.equal(await load(async () => new Response("invalid JSON")), null);
	writeFileSync(
		file,
		JSON.stringify({
			fetchedAt: Date.now(),
			data: { ...example, full_name: "acme/another" },
		}),
	);
	assert.equal(
		await load(async () => Response.json({ ...example, forks_count: -1 })),
		null,
	);
	assert.equal(
		await load(async () => {
			throw new Error("offline");
		}),
		null,
	);
	const noCache = createGitHubCardLoader({
		cacheDir: file,
		request: async () => Response.json(example),
	});
	assert.deepEqual(await noCache(key), example);
	assert.match(warnings.mock.calls.at(-1).arguments[0], /Could not save/);
});
