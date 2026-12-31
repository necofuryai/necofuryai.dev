import { PAGE_SIZE } from "../../constants/constants.ts";
import {
	isReaction,
	isReactionCollection,
	isReactionId,
	MAX_REACTION_IDS,
	REACTIONS,
	type Reaction,
	type ReactionCollection,
} from "../../constants/reactions.ts";
import type { BitFilters } from "../bits/bit-filters.ts";

export type ReactionItem = {
	id: string;
	counts: Record<Reaction, number>;
	mine: Reaction[];
};

export class ReactionError extends Error {
	readonly status: number;

	constructor(status: number) {
		super(`Reaction request failed (${status})`);
		this.status = status;
	}
}

const codes = Object.keys(REACTIONS);

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function count(value: unknown): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function validItem(value: unknown, id: string): value is ReactionItem {
	if (!record(value) || value.id !== id) return false;
	const { counts, mine } = value;
	return (
		record(counts) &&
		Object.keys(counts).length === codes.length &&
		codes.every((code) => count(counts[code])) &&
		Array.isArray(mine) &&
		new Set(mine).size === mine.length &&
		mine.every((code) => isReaction(code) && counts[code] !== 0)
	);
}

// Posts and Bits share the first-cookie exchange. After Swup navigation,
// the next read must see the pending write even if its card is gone.
let writes = Promise.resolve();

function waitForWrites(signal: AbortSignal) {
	signal.throwIfAborted();
	return new Promise<void>((resolve, reject) => {
		const cancel = () => reject(signal.reason);
		signal.addEventListener("abort", cancel, { once: true });
		writes
			.finally(() => signal.removeEventListener("abort", cancel))
			.then(resolve, reject);
	});
}

async function request(
	collection: ReactionCollection,
	path: string,
	method: "GET" | "PUT" | "DELETE",
	caller?: AbortSignal,
): Promise<unknown> {
	if (!isReactionCollection(collection))
		throw new Error("Invalid reaction collection");
	const timeout = AbortSignal.timeout(10_000);
	const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;
	// Capture earlier writes before setReaction queues this request. Waiting
	// and the optional cookie retry share the same deadline as the request.
	await waitForWrites(signal);
	const url = `/api/${collection}/${path}`;
	const init: RequestInit = {
		method,
		mode: "same-origin",
		credentials: "same-origin",
		cache: "no-store",
		redirect: "error",
		signal,
	};
	let response = await fetch(url, init);
	if (method === "PUT" && response.status === 428) {
		const reason: unknown = await response.json().catch(() => null);
		if (record(reason) && reason.error === "cookie_required") {
			response = await fetch(url, init);
		}
	}
	if (!response.ok) throw new ReactionError(response.status);
	return response.json();
}

export async function getReactions(
	collection: ReactionCollection,
	ids: string[],
	signal: AbortSignal,
): Promise<ReactionItem[]> {
	const unique = [...new Set(ids)];
	if (!unique.length) return [];
	if (unique.length > MAX_REACTION_IDS || !unique.every(isReactionId)) {
		throw new Error("Invalid reaction IDs");
	}
	const data = await request(
		collection,
		`reactions?ids=${unique.join(",")}`,
		"GET",
		signal,
	);
	if (
		!record(data) ||
		!Array.isArray(data.items) ||
		data.items.length !== unique.length ||
		!data.items.every((item, index) => validItem(item, unique[index]))
	)
		throw new Error("Invalid reactions");
	return data.items;
}

export async function getRanking(
	{ tags, match, page }: BitFilters,
	signal: AbortSignal,
) {
	if (!Number.isSafeInteger(page) || page < 1)
		throw new Error("Invalid Bits ranking page");
	const params = new URLSearchParams();
	for (const tag of tags) params.append("tag", tag);
	params.set("match", match);
	params.set("page", String(page));
	const data = await request("bits", `ranking?${params}`, "GET", signal);
	const offset = (page - 1) * PAGE_SIZE;
	if (
		!record(data) ||
		data.page !== page ||
		data.pageSize !== PAGE_SIZE ||
		!count(data.total) ||
		!Array.isArray(data.items) ||
		data.items.length !== Math.max(0, Math.min(PAGE_SIZE, data.total - offset))
	)
		throw new Error("Invalid Bits ranking");
	const items: { id: string; count: number }[] = [];
	const seen = new Set<string>();
	for (const item of data.items) {
		if (
			!record(item) ||
			!isReactionId(item.id) ||
			seen.has(item.id) ||
			!count(item.count) ||
			item.count > (items.at(-1)?.count ?? Number.MAX_SAFE_INTEGER)
		)
			throw new Error("Invalid Bits ranking item");
		seen.add(item.id);
		items.push({ id: item.id, count: item.count });
	}
	return { items, total: data.total, page, pageSize: PAGE_SIZE };
}

export async function setReaction(
	collection: ReactionCollection,
	id: string,
	emoji: Reaction,
	add: boolean,
) {
	if (!isReactionId(id) || !isReaction(emoji))
		throw new Error("Invalid reaction");
	const update = request(
		collection,
		`${id}/reactions/${emoji}`,
		add ? "PUT" : "DELETE",
	);
	// A timeout in the queue must not let later requests skip earlier writes.
	// Only the initiating card needs to handle the individual error.
	writes = Promise.allSettled([writes, update]).then(() => undefined);
	const data = await update;
	if (!validItem(data, id) || data.mine.includes(emoji) !== add)
		throw new Error("Invalid reaction update");
	return data;
}
