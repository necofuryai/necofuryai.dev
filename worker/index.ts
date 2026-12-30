import { isReaction } from "../src/constants/reactions.ts";
import { filterBits, parseBitFilters } from "../src/utils/bits/bit-filters.ts";
import { changeReaction, rankBits, readReactions } from "./reactions.ts";

const prefix = "/api/bits";
const cookieName = "__Host-bits-visitor";
const uuid =
	/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const maxBatch = 50;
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
	return value && uuid.test(value) ? value : undefined;
}

function validBit(bit: unknown): bit is Bit {
	if (!bit || typeof bit !== "object") return false;
	return (
		"id" in bit &&
		typeof bit.id === "string" &&
		uuid.test(bit.id) &&
		"published" in bit &&
		Number.isSafeInteger(bit.published) &&
		"tags" in bit &&
		Array.isArray(bit.tags) &&
		bit.tags.every((tag) => typeof tag === "string")
	);
}

async function loadCatalog(assets: Fetcher, url: URL): Promise<Bit[]> {
	// Read this deployment's public originals. Never forward cookies, query
	// strings or conditional request headers to the assets binding.
	const result = await assets.fetch(new URL(`${prefix}/catalog.json`, url));
	if (
		!result.ok ||
		!result.headers.get("Content-Type")?.startsWith("application/json")
	) {
		throw new Error("Missing Bits catalog");
	}
	const data: unknown = await result.json();
	if (!Array.isArray(data) || !data.every(validBit))
		throw new Error("Invalid Bits catalog");
	return data;
}

function parseIds(params: URLSearchParams) {
	if (params.size !== 1) return;
	const ids = params.get("ids")?.split(",");
	if (!ids || ids.length > maxBatch || !ids.every((id) => uuid.test(id)))
		return;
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

async function api(request: Request, env: Env, url: URL) {
	const path = url.pathname.slice(prefix.length);
	const read = path === "/reactions" || path === "/ranking";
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
	if (path === "/ranking") {
		const filters = rankingFilters(url);
		if (!filters) return json({ error: "invalid_filters" }, 400);
		const candidates = filterBits(await loadCatalog(env.ASSETS, url), filters);
		return json(await rankBits(env.REACTIONS_DB, candidates, filters.page));
	}

	const cookie = visitor(request);
	if (write) {
		const [, id, emoji] = write;
		if (!uuid.test(id) || !isReaction(emoji))
			return json({ error: "invalid_reaction" }, 400);
		const bits = await loadCatalog(env.ASSETS, url);
		if (!bits.some((bit) => bit.id === id))
			return json({ error: "not_found" }, 404);
		const add = request.method === "PUT";
		if (!cookie && add) {
			// Establish the cookie before writing. A lost first response or a
			// browser blocking cookies must not leave an unremovable reaction.
			return json({ error: "cookie_required" }, 428, {
				"Set-Cookie": `${cookieName}=${crypto.randomUUID()}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=31536000`,
			});
		}
		if (!cookie) {
			const [current] = await readReactions(env.REACTIONS_DB, [id]);
			return json(current);
		}
		return json(await changeReaction(env.REACTIONS_DB, id, emoji, cookie, add));
	}

	const ids = parseIds(url.searchParams);
	if (!ids) return json({ error: "invalid_ids" }, 400);
	const published = new Set(
		(await loadCatalog(env.ASSETS, url)).map((bit) => bit.id),
	);
	if (ids.some((id) => !published.has(id)))
		return json({ error: "not_found" }, 404);
	return json({ items: await readReactions(env.REACTIONS_DB, ids, cookie) });
}

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		if (url.pathname !== prefix && !url.pathname.startsWith(`${prefix}/`)) {
			return env.ASSETS.fetch(request);
		}
		try {
			return await api(request, env, url);
		} catch {
			// Do not log request headers, SQL parameters or visitor identifiers.
			return json({ error: "unavailable" }, 503);
		}
	},
} satisfies ExportedHandler<Env>;
