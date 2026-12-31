import {
	isReaction,
	isReactionCollection,
	isReactionId,
	MAX_REACTION_IDS,
	type ReactionCollection,
} from "../src/constants/reactions.ts";
import { filterBits, parseBitFilters } from "../src/utils/bits/bit-filters.ts";
import { changeReaction, rankBits, readReactions } from "./reactions.ts";

const cookieName = "__Host-bits-visitor";
type Bit = { id: string; published: number; tags: string[] };

function json(
	value: unknown,
	status = 200,
	headers: Record<string, string> = {},
) {
	return Response.json(value, {
		status,
		headers: {
			"Cache-Control": "private, no-store",
			// Static asset rules in public/_headers do not apply to Worker responses.
			"Content-Security-Policy":
				"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
			"X-Content-Type-Options": "nosniff",
			"X-Frame-Options": "DENY",
			"Referrer-Policy": "strict-origin-when-cross-origin",
			"Permissions-Policy": "camera=(), microphone=(), geolocation=()",
			"Strict-Transport-Security": "max-age=31536000; includeSubDomains",
			...headers,
		},
	});
}

function visitor(request: Request) {
	const cookies = request.headers.get("Cookie")?.split(";") ?? [];
	const prefix = `${cookieName}=`;
	const value = cookies
		.map((part) => part.trim())
		.find((part) => part.startsWith(prefix))
		?.slice(prefix.length);
	return isReactionId(value) ? value : undefined;
}

function validBit(bit: unknown): bit is Bit {
	if (!bit || typeof bit !== "object") return false;
	return (
		"id" in bit &&
		isReactionId(bit.id) &&
		"published" in bit &&
		Number.isSafeInteger(bit.published) &&
		"tags" in bit &&
		Array.isArray(bit.tags) &&
		bit.tags.every((tag) => typeof tag === "string")
	);
}

async function loadCatalog<T>(
	assets: Fetcher,
	url: URL,
	collection: ReactionCollection,
	valid: (entry: unknown) => entry is T,
): Promise<T[]> {
	// Read this deployment's public originals. Never forward cookies, query
	// strings or conditional request headers to the assets binding.
	const result = await assets.fetch(
		new URL(`/api/${collection}/catalog.json`, url),
	);
	if (
		!result.ok ||
		!result.headers.get("Content-Type")?.startsWith("application/json")
	) {
		throw new Error("Missing catalog");
	}
	const data: unknown = await result.json();
	if (!Array.isArray(data) || !data.every(valid))
		throw new Error("Invalid catalog");
	return data;
}

async function publishedIds(
	assets: Fetcher,
	url: URL,
	collection: ReactionCollection,
) {
	if (collection === "posts") {
		return new Set(await loadCatalog(assets, url, collection, isReactionId));
	}
	const bits = await loadCatalog(assets, url, collection, validBit);
	return new Set(bits.map((bit) => bit.id));
}

function parseIds(params: URLSearchParams) {
	if (params.size !== 1) return;
	const ids = params.get("ids")?.split(",");
	if (!ids || ids.length > MAX_REACTION_IDS || !ids.every(isReactionId)) return;
	return [...new Set(ids)];
}

async function hasBody(request: Request) {
	// Workers may expose an empty stream even for a bodyless PUT. Never
	// buffer an arbitrary client payload to decide whether it is empty.
	if (!request.body) return false;
	const length = request.headers.get("Content-Length");
	if (length !== null) return length !== "0";
	const reader = request.body.getReader();
	try {
		return !(await reader.read()).done;
	} finally {
		reader.releaseLock();
	}
}

function rankingFilters(url: URL) {
	for (const name of url.searchParams.keys()) {
		if (name !== "tag" && name !== "match" && name !== "page") return;
	}
	const match = url.searchParams.getAll("match");
	const page = url.searchParams.getAll("page");
	if (match.length > 1 || page.length > 1) return;
	const filters = parseBitFilters(url.search);
	if (match.length && match[0] !== filters.match) return;
	if (page.length && page[0] !== String(filters.page)) return;
	return filters;
}

async function api(
	request: Request,
	env: Env,
	url: URL,
	collection: ReactionCollection,
) {
	const path = url.pathname.slice(`/api/${collection}`.length);
	const ranking = collection === "bits" && path === "/ranking";
	const read = path === "/reactions" || ranking;
	const write = path.match(/^\/([^/]+)\/reactions\/([^/]+)$/);
	if (!read && !write) return json({ error: "not_found" }, 404);
	const allowed = read ? ["GET", "HEAD"] : ["PUT", "DELETE"];
	if (!allowed.includes(request.method)) {
		return json({ error: "method_not_allowed" }, 405, {
			Allow: allowed.join(", "),
		});
	}
	if (url.search.length > 4096) return json({ error: "query_too_long" }, 414);
	if (write) {
		const site = request.headers.get("Sec-Fetch-Site");
		if (
			request.headers.get("Origin") !== url.origin ||
			(site && site !== "same-origin")
		) {
			return json({ error: "forbidden" }, 403);
		}
		if (url.search || (await hasBody(request)))
			return json({ error: "unexpected_input" }, 400);
	}

	// Use the edge-provided address only for short-lived throttling. Issuing
	// a fresh cookie must not reset the write budget.
	const limiter = read ? env.REACTION_READS : env.REACTION_WRITES;
	const key = request.headers.get("CF-Connecting-IP") ?? "unknown";
	if (!(await limiter.limit({ key })).success) {
		return json({ error: "rate_limited" }, 429, { "Retry-After": "60" });
	}
	if (ranking) {
		const filters = rankingFilters(url);
		if (!filters) return json({ error: "invalid_filters" }, 400);
		const bits = await loadCatalog(env.ASSETS, url, collection, validBit);
		const candidates = filterBits(bits, filters);
		return json(await rankBits(env.REACTIONS_DB, candidates, filters.page));
	}

	const cookie = visitor(request);
	const db = env.REACTIONS_DB;
	if (write) {
		const [, id, emoji] = write;
		if (!isReactionId(id) || !isReaction(emoji))
			return json({ error: "invalid_reaction" }, 400);
		const published = await publishedIds(env.ASSETS, url, collection);
		if (!published.has(id)) return json({ error: "not_found" }, 404);
		const add = request.method === "PUT";
		if (!cookie && add) {
			// Establish the cookie before writing. A lost first response or a
			// browser blocking cookies must not leave an unremovable reaction.
			return json({ error: "cookie_required" }, 428, {
				"Set-Cookie": `${cookieName}=${crypto.randomUUID()}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=31536000`,
			});
		}
		if (!cookie) {
			const [current] = await readReactions(db, collection, [id]);
			return json(current);
		}
		return json(await changeReaction(db, collection, id, emoji, cookie, add));
	}

	const ids = parseIds(url.searchParams);
	if (!ids) return json({ error: "invalid_ids" }, 400);
	const published = await publishedIds(env.ASSETS, url, collection);
	if (ids.some((id) => !published.has(id)))
		return json({ error: "not_found" }, 404);
	return json({ items: await readReactions(db, collection, ids, cookie) });
}

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		const [, namespace, collection] = url.pathname.split("/", 3);
		if (namespace !== "api" || !isReactionCollection(collection)) {
			return env.ASSETS.fetch(request);
		}
		try {
			return await api(request, env, url, collection);
		} catch {
			// Do not log request headers, SQL parameters or visitor identifiers.
			return json({ error: "unavailable" }, 503);
		}
	},
} satisfies ExportedHandler<Env>;
