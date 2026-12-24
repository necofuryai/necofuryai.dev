import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../../worker/index.ts";

const origin = "https://blog.example";
const id = "baf9b80a-4341-4324-a3a4-81d2526354ec";
const second = "bc478989-57ca-45d9-ad49-ad0b67f72f1c";
const path = `/api/bits/${id}/reactions/heart`;
const catalog = [id, second].map((id, i) => ({
	id,
	tags: ["Go"],
	published: i,
}));
const allowed = { limit: async () => ({ success: true }) };
function bindings(overrides) {
	return {
		REACTION_READS: allowed,
		REACTION_WRITES: allowed,
		ASSETS: { fetch: async () => Response.json(catalog) },
		...overrides,
	};
}

function request(path, method = "GET", headers = {}) {
	return new Request(origin + path, {
		method,
		headers: { Origin: origin, ...headers },
	});
}

test("rate limits apply before catalog and D1 access, independently for reads and writes", async () => {
	for (const [method, target, binding] of [
		["GET", "/api/bits/ranking", "REACTION_READS"],
		["GET", `/api/bits/reactions?ids=${id}`, "REACTION_READS"],
		["PUT", path, "REACTION_WRITES"],
		["DELETE", path, "REACTION_WRITES"],
	]) {
		const env = { [binding]: { limit: async () => ({ success: false }) } };
		const response = await worker.fetch(request(target, method), env);
		assert.equal(response.status, 429);
		assert.equal(response.headers.get("Retry-After"), "60");
		assert.equal(response.headers.has("Set-Cookie"), false);
		assert.deepEqual(await response.json(), { error: "rate_limited" });
	}
});

test("catalog, rate limiter and database failures stay private and never issue a cookie", async () => {
	const fail = () => {
		throw new Error("internal error details");
	};
	for (const override of [
		{ REACTION_WRITES: { limit: fail } },
		{ ASSETS: { fetch: async () => new Response("404", { status: 404 }) } },
		{ ASSETS: { fetch: async () => Response.json([{ id }]) } },
		{ REACTIONS_DB: { prepare: fail } },
		{ REACTIONS_DB: { prepare: () => ({ bind: () => ({}) }), batch: fail } },
	]) {
		const response = await worker.fetch(
			request(path, "PUT", {
				Cookie: `__Host-bits-visitor=${crypto.randomUUID()}`,
			}),
			bindings(override),
		);
		assert.equal(response.status, 503);
		assert.equal(response.headers.has("Set-Cookie"), false);
		assert.match(response.headers.get("Cache-Control"), /no-store/);
		assert.deepEqual(await response.json(), { error: "unavailable" });
	}
});

test("empty rankings and ordinary pages work without a database", async () => {
	const env = bindings({
		ASSETS: {
			fetch: async (request) =>
				new URL(request.url ?? request).pathname === "/api/bits/catalog.json"
					? Response.json([])
					: new Response("archive"),
		},
	});
	const response = await worker.fetch(request("/api/bits/ranking"), env);
	assert.deepEqual((await response.json()).items, []);
	for (const path of ["/archive/", "/api/bits-elsewhere", "/bits/"]) {
		assert.equal(
			await (await worker.fetch(request(path), { ASSETS: env.ASSETS })).text(),
			"archive",
		);
	}
});

test("D1 receives per-Bit keys, not the cookie or IP address", async () => {
	const values = [];
	const env = bindings({
		REACTIONS_DB: {
			prepare: () => ({
				bind: (json) => {
					values.push(JSON.parse(json));
					return { all: async () => ({ results: [] }) };
				},
			}),
		},
	});
	const url = `/api/bits/reactions?ids=${id},${second}`;
	const cookie = crypto.randomUUID();
	for (const value of [cookie, cookie, crypto.randomUUID(), "invalid"]) {
		const response = await worker.fetch(
			request(url, "GET", {
				Cookie: `__Host-bits-visitor=${value}`,
				"CF-Connecting-IP": "192.0.2.10",
			}),
			env,
		);
		assert.equal(response.status, 200);
		assert.ok(!(await response.text()).includes(value));
	}
	assert.deepEqual(Object.keys(values[0]), [id, second]);
	assert.ok(/^[0-9a-f]{64}$/.test(values[0][id]));
	assert.notEqual(values[0][id], values[0][second]);
	assert.deepEqual(values[0], values[1]);
	assert.notEqual(values[0][id], values[2][id]);
	assert.deepEqual(values[3], { [id]: "", [second]: "" });
});
