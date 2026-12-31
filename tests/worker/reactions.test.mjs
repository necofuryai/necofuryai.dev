import assert from "node:assert/strict";
import { once } from "node:events";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { migrate, serve } from "../../scripts/local-worker.mjs";
import { PAGE_SIZE } from "../../src/constants/constants.ts";
import { REACTIONS } from "../../src/constants/reactions.ts";

const home = mkdtempSync(join(tmpdir(), "reactions-worker-"));
const assets = join(home, "assets");
const id = (n) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
const route = (n, emoji, collection = "bits") =>
	`/api/${collection}/${id(n)}/reactions/${emoji}`;
const list = (ids, collection = "bits") =>
	`/api/${collection}/reactions?ids=${ids.join(",")}`;
const ranking = "/api/bits/ranking";
const empty = Object.fromEntries(Object.keys(REACTIONS).map((key) => [key, 0]));
let server;
let origin;

before(async () => {
	// A dedicated site leaves the author's manuscripts and local database alone.
	for (const dir of [
		"api/bits",
		"api/posts",
		"bits",
		"posts",
		"en",
		"_astro",
		"pagefind",
	]) {
		mkdirSync(join(assets, dir), { recursive: true });
	}
	copyFileSync(
		new URL("../../public/_headers", import.meta.url),
		join(assets, "_headers"),
	);
	writeFileSync(join(assets, "_astro/site.css"), "body {}");
	writeFileSync(join(assets, "_astro/site.js"), "export {}");
	writeFileSync(join(assets, "pagefind/pagefind.js"), "export {}");
	writeFileSync(join(assets, "bits/index.html"), "Bits");
	writeFileSync(join(assets, "posts/index.html"), "Posts");
	writeFileSync(join(assets, "404.html"), "Japanese 404");
	writeFileSync(join(assets, "en/404.html"), "English 404");
	const bits = Array.from({ length: 120 }, (_, i) => ({
		id: id(i),
		published: 1_750_000_000_000 - Math.floor(i / 2),
		tags: i === 119 ? ["Go", "C++"] : i % 2 === 0 ? ["Go"] : ["AWS"],
	}));
	writeFileSync(join(assets, "api/bits/catalog.json"), JSON.stringify(bits));
	// One UUID is shared. Only Posts publishes id(200). Draft id(900) is absent.
	writeFileSync(
		join(assets, "api/posts/catalog.json"),
		JSON.stringify([id(0), id(200)]),
	);
	await migrate(home);
	server = serve(home, assets);
	// Wrangler reports its actual port over IPC, avoiding fixed ports and sleeps.
	const signal = AbortSignal.timeout(30_000);
	const [event] = await Promise.race([
		once(server, "message", { signal }),
		once(server, "exit", { signal }).then(([code]) => {
			throw new Error(`Local Worker exited before startup (${code})`);
		}),
	]);
	const { event: name, ip, port } = JSON.parse(event);
	assert.equal(name, "DEV_SERVER_READY");
	assert.equal(ip, "127.0.0.1");
	assert.ok(Number.isInteger(port) && port > 0);
	origin = `http://${ip}:${port}`;
});

after(async () => {
	try {
		if (server && server.exitCode === null && server.signalCode === null) {
			const exited = once(server, "exit", {
				signal: AbortSignal.timeout(10_000),
			});
			server.kill("SIGINT");
			await exited;
		}
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

const assetPolicy =
	"base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'";
const apiPolicy =
	"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

function assertSecurityHeaders(response, policy) {
	const { headers, url } = response;
	assert.equal(headers.get("X-Content-Type-Options"), "nosniff", url);
	assert.equal(headers.get("X-Frame-Options"), "DENY", url);
	assert.equal(headers.get("Content-Security-Policy"), policy, url);
	assert.equal(
		headers.get("Referrer-Policy"),
		"strict-origin-when-cross-origin",
		url,
	);
	assert.equal(
		headers.get("Permissions-Policy"),
		"camera=(), microphone=(), geolocation=()",
		url,
	);
	assert.equal(
		headers.get("Strict-Transport-Security"),
		"max-age=31536000; includeSubDomains",
		url,
	);
}

async function call(
	path,
	{ method = "GET", cookie, status = 200, headers, body } = {},
) {
	const response = await fetch(origin + path, {
		method,
		redirect: "manual",
		body,
		headers: { Origin: origin, ...(cookie && { Cookie: cookie }), ...headers },
	});
	assert.equal(
		response.status,
		status,
		`${method} ${path}: ${response.status}`,
	);
	assert.match(response.headers.get("content-type"), /^application\/json/);
	assert.match(response.headers.get("cache-control"), /private, no-store/);
	assert.equal(response.headers.get("access-control-allow-origin"), null);
	assertSecurityHeaders(response, apiPolicy);
	const set = response.headers.get("set-cookie");
	if (status !== 428) assert.ok(!set);
	return { data: await response.json(), set, headers: response.headers };
}

test("the Worker preserves asset redirects and both 404 pages", async () => {
	const redirect = await fetch(`${origin}/bits`, { redirect: "manual" });
	assert.ok([301, 307, 308].includes(redirect.status));
	assert.equal(
		new URL(redirect.headers.get("location"), origin).pathname,
		"/bits/",
	);
	for (const [path, status, body] of [
		["/bits/", 200, "Bits"],
		["/posts/", 200, "Posts"],
		["/missing/", 404, "Japanese 404"],
		["/en/missing/", 404, "English 404"],
	]) {
		const response = await fetch(origin + path);
		assert.equal(response.status, status);
		assertSecurityHeaders(response, assetPolicy);
		assert.equal(await response.text(), body);
	}
	await call("/api/bits/catalog.json", { status: 404 });
	await call("/api/posts/catalog.json", { status: 404 });
	await call("/api/posts/ranking", { status: 404 });
});

test("scripts and styles keep their MIME types and cache rules with nosniff", async () => {
	for (const [path, mime] of [
		["/_astro/site.js", /^(?:application|text)\/javascript\b/],
		["/_astro/site.css", /^text\/css\b/],
		["/pagefind/pagefind.js", /^(?:application|text)\/javascript\b/],
	]) {
		const response = await fetch(origin + path, { method: "HEAD" });
		assert.equal(response.status, 200, path);
		assertSecurityHeaders(response, assetPolicy);
		assert.match(response.headers.get("Content-Type"), mime, path);
		const cache = response.headers.get("Cache-Control") ?? "";
		assert.equal(
			cache.includes("immutable"),
			path.startsWith("/_astro/"),
			path,
		);
	}
});

test("reaction APIs take precedence over static assets on navigations and HEAD probes", async () => {
	// Node's fetch sets Sec-Fetch-Mode itself. Use HTTP to simulate a browser
	// navigation to a path that also has an actual file in the assets bundle.
	for (const [path, status, type] of [
		["/api/bits", 404, "application/json"],
		["/api/bits/catalog.json", 404, "application/json"],
		["/api/posts", 404, "application/json"],
		["/api/posts/catalog.json", 404, "application/json"],
		[list([id(0)], "posts"), 200, "application/json"],
		[ranking, 200, "application/json"],
		["/en/missing/", 404, "text/html"],
	]) {
		const response = await new Promise((resolve, reject) => {
			const headers = { "Sec-Fetch-Mode": "navigate", Accept: "text/html" };
			get(origin + path, { headers }, resolve).on("error", reject);
		});
		response.resume();
		assert.equal(response.statusCode, status, path);
		assert.equal(response.headers["content-type"]?.split(";")[0], type, path);
	}
	for (const path of [ranking, list([id(0)], "posts")]) {
		const head = await fetch(origin + path, {
			method: "HEAD",
			redirect: "manual",
		});
		assert.equal(head.status, 200);
		assertSecurityHeaders(head, apiPolicy);
		assert.match(head.headers.get("content-type"), /^application\/json/);
		assert.equal(head.headers.get("cache-control"), "private, no-store");
		assert.equal(head.headers.has("set-cookie"), false);
	}
});

test("a first PUT issues a private identity and keeps retries, visitors and Bits independent", async () => {
	const path = route(4, "thumbs_up");
	const before = await call(list([id(4)]));
	assert.deepEqual(before.data.items, [{ id: id(4), counts: empty, mine: [] }]);
	const bootstrap = await call(path, { method: "PUT", status: 428 });
	assert.deepEqual(bootstrap.data, { error: "cookie_required" });
	assert.ok(bootstrap.set?.startsWith("__Host-bits-visitor="));
	for (const attribute of [
		"Path=/",
		"Secure",
		"HttpOnly",
		"SameSite=Strict",
		"Max-Age=31536000",
	]) {
		assert.ok(bootstrap.set.split("; ").includes(attribute));
	}
	// A retry with no cookie must still leave the original counts intact.
	await call(path, { method: "PUT", status: 428 });
	assert.deepEqual((await call(list([id(4)]))).data, before.data);
	const cookie = bootstrap.set.split(";")[0];
	const first = await call(path, { method: "PUT", cookie });
	assert.deepEqual(first.data, {
		id: id(4),
		counts: { ...empty, thumbs_up: 1 },
		mine: ["thumbs_up"],
	});
	const responses = await Promise.all(
		Array.from({ length: 3 }, () => call(path, { method: "PUT", cookie })),
	);
	for (const item of responses) assert.deepEqual(item.data, first.data);
	const another = await call(path, { method: "PUT", status: 428 });
	assert.ok(another.set && another.set !== bootstrap.set);
	const second = await call(path, {
		method: "PUT",
		cookie: another.set.split(";")[0],
	});
	assert.equal(second.data.counts.thumbs_up, 2);
	await call(route(4, "heart"), { method: "PUT", cookie });
	await call(route(5, "thumbs_down"), { method: "PUT", cookie });
	const batch = list([id(5), id(4), id(5)]);
	const own = await call(batch, { cookie: `other=1; ${cookie}` });
	assert.deepEqual(
		own.data.items.map((row) => [row.id, row.mine]),
		[
			[id(5), ["thumbs_down"]],
			[id(4), ["thumbs_up", "heart"]],
		],
	);
	assert.deepEqual(
		(await call(batch)).data.items.map((row) => row.mine),
		[[], []],
	);
	const anonymous = await call(path, { method: "DELETE" });
	assert.equal(anonymous.data.counts.thumbs_up, 2);
	for (let i = 0; i < 2; i++) {
		const removed = await call(path, { method: "DELETE", cookie });
		assert.equal(removed.data.counts.thumbs_up, 1);
		assert.deepEqual(removed.data.mine, ["heart"]);
	}
	const other = await call(batch, { cookie: another.set.split(";")[0] });
	assert.deepEqual(
		other.data.items.map((row) => row.mine),
		[[], ["thumbs_up"]],
	);
});

test("Post retries are idempotent and never change the Bit with the same ID or its rank", async () => {
	const path = route(0, "heart", "posts");
	const posts = list([id(200), id(0), id(200)], "posts");
	const bootstrap = await call(path, { method: "PUT", status: 428 });
	assert.deepEqual(bootstrap.data, { error: "cookie_required" });
	assert.ok(bootstrap.set?.startsWith("__Host-bits-visitor="));
	const cookie = bootstrap.set.split(";")[0];
	const initial = { id: id(0), counts: empty, mine: [] };
	const added = { id: id(0), counts: { ...empty, heart: 1 }, mine: ["heart"] };
	const other = { ...initial, id: id(200) };
	assert.deepEqual((await call(posts)).data.items, [other, initial]);
	for (let i = 0; i < 2; i++) {
		const result = await call(path, { method: "PUT", cookie });
		assert.deepEqual(result.data, added);
	}
	assert.deepEqual((await call(posts, { cookie })).data.items, [other, added]);
	const anonymous = await call(posts);
	assert.deepEqual(anonymous.data.items, [other, { ...added, mine: [] }]);
	const bits = await call(list([id(0)]), { cookie });
	assert.deepEqual(bits.data.items, [initial]);
	const ranked = (await call(ranking)).data.items;
	assert.equal(ranked.find((row) => row.id === id(0))?.count, 0);
	for (let i = 0; i < 2; i++) {
		const result = await call(path, { method: "DELETE", cookie });
		assert.deepEqual(result.data, initial);
	}
	const removed = await call(posts, { cookie });
	assert.deepEqual(removed.data.items, [other, initial]);
});

test("rank all published matches before pagination, including ties and zeroes", async () => {
	const first = await call(route(119, "thumbs_up"), {
		method: "PUT",
		status: 428,
	});
	const cookie = first.set.split(";")[0];
	for (const emoji of Object.keys(REACTIONS)) {
		await call(route(119, emoji), { method: "PUT", cookie });
	}
	const all = (await call(ranking)).data;
	assert.equal(all.total, 120);
	assert.equal(all.pageSize, PAGE_SIZE);
	assert.equal(all.items.length, PAGE_SIZE);
	assert.deepEqual(all.items[0], { id: id(119), count: 7 });
	const match = (await call(`${ranking}?tag=Go&tag=C%2B%2B&match=all`)).data;
	assert.deepEqual(match.items, [{ id: id(119), count: 7 }]);
	assert.equal(match.total, 1);
	const either = (await call(`${ranking}?tag=AWS&tag=C%2B%2B`)).data;
	assert.equal(either.total, 60);
	assert.deepEqual(either.items[0], { id: id(119), count: 7 });
	const last = (await call(`${ranking}?page=15`)).data;
	assert.equal(last.page, 15);
	assert.deepEqual(last.items.at(-1), { id: id(118), count: 0 });
	assert.deepEqual((await call(`${ranking}?tag=missing`)).data.items, []);
	await call(`${ranking}?match=none`, { status: 400 });
	await call(`${ranking}?page=0`, { status: 400 });
});

test("neither catalog grants access to the other collection's IDs", async () => {
	await call(list([id(0), id(200)]), { status: 404 });
	await call(list([id(0), id(1)], "posts"), { status: 404 });
	for (const collection of ["bits", "posts"]) {
		await call(list([`post:${id(0)}`], collection), { status: 400 });
	}
});

for (const collection of ["bits", "posts"]) {
	test(`${collection} rejects cross-site changes, drafts, bad inputs and unsupported methods`, async () => {
		const path = route(0, "eyes", collection);
		for (const headers of [
			{ Origin: "https://other.example" },
			{ Origin: "null" },
			{ "Sec-Fetch-Site": "cross-site" },
		]) {
			await call(path, { method: "PUT", headers, status: 403 });
		}
		const missingOrigin = await fetch(origin + path, { method: "DELETE" });
		assert.equal(missingOrigin.status, 403);
		await call(path, { method: "PUT", body: "not allowed", status: 400 });
		await call(`${path}?foo=1`, { method: "DELETE", status: 400 });
		await call(route(900, "heart", collection), { method: "PUT", status: 404 });
		await call(route(0, "constructor", collection), {
			method: "PUT",
			status: 400,
		});
		await call(list([id(0), id(900)], collection), { status: 404 });
		for (const ids of [[], ["no-id"], Array(51).fill(id(0))]) {
			await call(list(ids, collection), { status: 400 });
		}
		const unsupported = await call(path, { method: "POST", status: 405 });
		assert.equal(unsupported.headers.get("allow"), "PUT, DELETE");
		const result = await call(list([id(0)], collection));
		assert.equal(result.data.items[0].counts.eyes, 0);
	});
}
