import assert from "node:assert/strict";
import { test } from "node:test";
import { PAGE_SIZE } from "../../src/constants/constants.ts";
import { REACTIONS } from "../../src/constants/reactions.ts";
import {
	getRanking,
	getReactions,
	ReactionError,
	setReaction,
} from "../../src/utils/reactions/client.ts";

const id = "baf9b80a-4341-4324-a3a4-81d2526354ec";
const second = "bc478989-57ca-45d9-ad49-ad0b67f72f1c";
const counts = Object.fromEntries(
	Object.keys(REACTIONS).map((key) => [key, 0]),
);
const first = { id, counts: { ...counts, heart: 2 }, mine: ["heart"] };
const other = { id: second, counts, mine: [] };
const filters = {
	tags: ["C++", "技術 & #1"],
	match: "all",
	page: 2,
	sort: "popular",
	tagSort: "count",
};
const ranking = {
	items: [
		{ id, count: 2 },
		{ id: second, count: 0 },
	],
	total: PAGE_SIZE + 2,
	pageSize: PAGE_SIZE,
	page: 2,
};
const { signal } = new AbortController();

function checkRequest(init, method) {
	assert.equal(init.method, method);
	assert.equal(init.mode, "same-origin");
	assert.equal(init.credentials, "same-origin");
	assert.equal(init.cache, "no-store");
	assert.equal(init.redirect, "error");
	assert.equal(init.body, undefined);
	assert.ok(init.signal instanceof AbortSignal);
}

test("batch reads preserve the order of distinct IDs in one private request", async (t) => {
	const request = t.mock.method(globalThis, "fetch", async (url, init) => {
		assert.equal(url, `/api/bits/reactions?ids=${id},${second}`);
		checkRequest(init, "GET");
		return Response.json({ items: [first, other] });
	});
	assert.deepEqual(await getReactions("bits", [], signal), []);
	assert.deepEqual(await getReactions("bits", [id, second, id], signal), [
		first,
		other,
	]);
	await assert.rejects(getReactions("bits", ["../"], signal));
	await assert.rejects(
		getReactions(
			"bits",
			Array.from({ length: 51 }, () => crypto.randomUUID()),
			signal,
		),
	);
	assert.equal(request.mock.callCount(), 1);
});

test("post reads and writes use only the post's reaction routes", async (t) => {
	const path = `/api/posts/${id}/reactions/heart`;
	const empty = { id, counts, mine: [] };
	const expected = [
		["GET", `/api/posts/reactions?ids=${id}`, { items: [first] }],
		["PUT", path, first],
		["DELETE", path, empty],
	];
	t.mock.method(globalThis, "fetch", async (url, init) => {
		const [method, route, reply] = expected.shift();
		checkRequest(init, method);
		assert.equal(url, route);
		return Response.json(reply);
	});
	assert.deepEqual(await getReactions("posts", [id], signal), [first]);
	assert.deepEqual(await setReaction("posts", id, "heart", true), first);
	assert.deepEqual(await setReaction("posts", id, "heart", false), empty);
	assert.equal(expected.length, 0);
});

test("invalid collections, IDs and emoji cannot change a request path", async (t) => {
	const request = t.mock.method(globalThis, "fetch", async () => {
		throw new Error("unexpected fetch");
	});
	for (const collection of ["post", "../bits", "posts/../bits"]) {
		await assert.rejects(getReactions(collection, [id], signal), /collection/);
		await assert.rejects(
			setReaction(collection, id, "heart", true),
			/collection/,
		);
	}
	for (const collection of ["bits", "posts"]) {
		for (const invalid of ["../", [id]]) {
			await assert.rejects(getReactions(collection, [invalid], signal));
			await assert.rejects(setReaction(collection, invalid, "heart", true));
		}
		for (const invalid of ["../", ["heart"]]) {
			await assert.rejects(setReaction(collection, id, invalid, true));
		}
	}
	assert.equal(request.mock.callCount(), 0);
});

test("rejects incomplete batches, invalid totals and inconsistent visitor reactions", async (t) => {
	let items;
	t.mock.method(globalThis, "fetch", async () => Response.json({ items }));
	for (items of [
		[first],
		[other, first],
		[first, first],
		[null, other],
		...[-1, 1.5, "1", undefined, Number.MAX_SAFE_INTEGER + 1].map((heart) => [
			{ ...first, counts: { ...counts, heart } },
			other,
		]),
		[{ ...first, counts: { ...first.counts, unknown: 0 } }, other],
		...[[null], ["unknown"], ["heart", "heart"], ["eyes"]].map((mine) => [
			{ ...first, mine },
			other,
		]),
	]) {
		await assert.rejects(
			getReactions("bits", [id, second], signal),
			/Invalid reaction/,
		);
	}
});

test("ranking sends only repeated tags, match and page and accepts an empty past-the-end page", async (t) => {
	let result = ranking;
	t.mock.method(globalThis, "fetch", async (url, init) => {
		checkRequest(init, "GET");
		const parsed = new URL(url, "https://blog.example");
		assert.equal(parsed.pathname, "/api/bits/ranking");
		assert.deepEqual(
			[...parsed.searchParams],
			[
				["tag", "C++"],
				["tag", "技術 & #1"],
				["match", "all"],
				["page", "2"],
			],
		);
		return Response.json(result);
	});
	assert.deepEqual(await getRanking(filters, signal), ranking);
	result = { ...ranking, items: [], total: PAGE_SIZE };
	assert.deepEqual(await getRanking(filters, signal), result);
});

test("rejects inconsistent ranking metadata, lengths, IDs and counts", async (t) => {
	let patch;
	t.mock.method(globalThis, "fetch", async () =>
		Response.json({ ...ranking, ...patch }),
	);
	const [a, b] = ranking.items;
	for (patch of [
		{ page: 1 },
		{ pageSize: PAGE_SIZE + 1 },
		{ total: -1, items: [] },
		{ total: "10" },
		{ items: [a] },
		{ items: [a, a] },
		{ items: [b, a] },
		{ items: [a, { id: second, count: -1 }] },
		{ items: [a, { id: "invalid", count: 0 }] },
	]) {
		await assert.rejects(getRanking(filters, signal), /Invalid Bits/);
	}
});

test("serializes the first PUT and its single retry across cards before later reads", async (t) => {
	const started = Promise.withResolvers();
	const retry = Promise.withResolvers();
	const calls = [];
	t.mock.method(globalThis, "fetch", async (url, init) => {
		calls.push([init.method, url]);
		if (init.method === "PUT") {
			checkRequest(init, "PUT");
			if (calls.length === 1)
				return Response.json({ error: "cookie_required" }, { status: 428 });
			started.resolve();
			return retry.promise;
		}
		if (init.method === "DELETE") {
			checkRequest(init, "DELETE");
			return Response.json(other);
		}
		return Response.json(
			url.includes("/ranking") ? ranking : { items: [first] },
		);
	});
	const pending = Promise.all([
		setReaction("bits", id, "heart", true),
		setReaction("bits", second, "eyes", false),
		getReactions("bits", [id], signal),
		getRanking(filters, signal),
	]);
	await started.promise;
	const put = ["PUT", `/api/bits/${id}/reactions/heart`];
	assert.deepEqual(calls, [put, put]);
	retry.resolve(Response.json(first));
	assert.deepEqual(await pending, [first, other, [first], ranking]);
	assert.deepEqual(calls[2], ["DELETE", `/api/bits/${second}/reactions/eyes`]);
	assert.equal(calls.length, 5);
});

test("a Swup visit to Bits waits for a pending post write and preserves both routes", async (t) => {
	const pending = Promise.withResolvers();
	const calls = [];
	t.mock.method(globalThis, "fetch", async (url, init) => {
		calls.push([init.method, url]);
		if (init.method === "PUT") return pending.promise;
		if (init.method === "DELETE") return Response.json(other);
		return Response.json({ items: [other] });
	});
	const post = setReaction("posts", id, "heart", true);
	const bit = setReaction("bits", second, "eyes", false);
	const read = getReactions("bits", [second], signal);
	await new Promise((resolve) => setImmediate(resolve));
	const put = ["PUT", `/api/posts/${id}/reactions/heart`];
	assert.deepEqual(calls, [put]);
	pending.resolve(Response.json(first));
	const results = await Promise.all([post, bit, read]);
	assert.deepEqual(results, [first, other, [other]]);
	assert.deepEqual(calls, [
		put,
		["DELETE", `/api/bits/${second}/reactions/eyes`],
		["GET", `/api/bits/reactions?ids=${second}`],
	]);
});

test("HTTP failures preserve their status and only cookie_required on PUT gets a retry", async (t) => {
	let reply;
	const request = t.mock.method(globalThis, "fetch", async () => reply.clone());
	for (const [add, status, reason, attempts] of [
		[true, 428, "cookie_required", 2],
		[false, 428, "cookie_required", 1],
		[true, 428, "other", 1],
		[true, 429, "rate_limited", 1],
		[true, 404, "not_found", 1],
		[true, 503, "unavailable", 1],
	]) {
		reply = Response.json({ error: reason }, { status });
		request.mock.resetCalls();
		await assert.rejects(
			setReaction("bits", id, "heart", add),
			(error) => error instanceof ReactionError && error.status === status,
		);
		assert.equal(request.mock.callCount(), attempts);
	}
});

test("a lost or inconsistent write response never replays or blocks the next operation", async (t) => {
	const replies = [null, other, first, first];
	const request = t.mock.method(globalThis, "fetch", async () => {
		const item = replies.shift();
		if (!item) throw new TypeError("offline");
		return Response.json(item);
	});
	await assert.rejects(setReaction("bits", id, "heart", true), /offline/);
	await assert.rejects(
		setReaction("bits", id, "heart", true),
		/Invalid reaction/,
	);
	await assert.rejects(
		setReaction("bits", id, "heart", false),
		/Invalid reaction/,
	);
	assert.deepEqual(await setReaction("bits", id, "heart", true), first);
	assert.equal(request.mock.callCount(), 4);
});

test("a failure while removing the abort listener rejects the waiting request", async (t) => {
	const timeout = new AbortController();
	const failure = new Error("listener cleanup failed");
	t.mock.method(AbortSignal, "timeout", () => timeout.signal);
	t.mock.method(timeout.signal, "removeEventListener", () => {
		throw failure;
	});
	const request = t.mock.method(globalThis, "fetch", async () =>
		Response.json(first),
	);
	await assert.rejects(setReaction("bits", id, "heart", true), failure);
	assert.equal(request.mock.callCount(), 0);
});

test("a failed write releases a queued read without passing on the write error", async (t) => {
	const pending = Promise.withResolvers();
	const request = t.mock.method(globalThis, "fetch", async (_url, init) =>
		init.method === "PUT" ? pending.promise : Response.json({ items: [first] }),
	);
	const write = setReaction("bits", id, "heart", true);
	const read = getReactions("bits", [id], signal);
	await new Promise((resolve) => setImmediate(resolve));
	assert.equal(request.mock.callCount(), 1);
	pending.reject(new TypeError("offline"));
	await assert.rejects(write, /offline/);
	assert.deepEqual(await read, [first]);
	assert.equal(request.mock.callCount(), 2);
});

test("canceling a queued read leaves the pending write untouched", async (t) => {
	const controller = new AbortController();
	const pending = Promise.withResolvers();
	const request = t.mock.method(globalThis, "fetch", () => pending.promise);
	const write = setReaction("bits", id, "heart", true);
	const read = getReactions("bits", [id], controller.signal);
	controller.abort();
	await assert.rejects(read, { name: "AbortError" });
	pending.resolve(Response.json(first));
	assert.deepEqual(await write, first);
	assert.equal(request.mock.callCount(), 1);
});

test("a timed-out queued write never runs or lets a later request skip the pending write", async (t) => {
	const pending = Promise.withResolvers();
	const request = t.mock.method(globalThis, "fetch", async (_url, init) =>
		init.method === "PUT" ? pending.promise : Response.json({ items: [first] }),
	);
	const write = setReaction("bits", id, "heart", true);
	const timeout = new AbortController();
	const timer = t.mock.method(AbortSignal, "timeout", () => timeout.signal);
	const expired = setReaction("bits", second, "eyes", false);
	timer.mock.restore();
	timeout.abort(new DOMException("Timed out", "TimeoutError"));
	await assert.rejects(expired, { name: "TimeoutError" });
	const read = getReactions("bits", [id], signal);
	await new Promise((resolve) => setImmediate(resolve));
	assert.equal(request.mock.callCount(), 1);
	pending.resolve(Response.json(first));
	assert.deepEqual(await Promise.all([write, read]), [first, [first]]);
	assert.equal(request.mock.callCount(), 2);
});

test("an in-flight read can be canceled by the caller or the request timeout", async (t) => {
	const timeout = new AbortController();
	t.mock.method(AbortSignal, "timeout", () => timeout.signal);
	t.mock.method(globalThis, "fetch", async (_url, { signal }) => {
		return new Promise((_, reject) => {
			signal.addEventListener("abort", () => reject(signal.reason), {
				once: true,
			});
		});
	});
	const controller = new AbortController();
	const read = getReactions("bits", [id], controller.signal);
	const ranked = getRanking(filters, signal);
	await new Promise((resolve) => setImmediate(resolve));
	controller.abort();
	timeout.abort(new DOMException("Timed out", "TimeoutError"));
	await assert.rejects(read, { name: "AbortError" });
	await assert.rejects(ranked, { name: "TimeoutError" });
});
