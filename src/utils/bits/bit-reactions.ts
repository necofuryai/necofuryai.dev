import { PAGE_SIZE } from "../../constants/constants.ts";
import {
	isReaction,
	REACTIONS,
	type Reaction,
} from "../../constants/reactions.ts";
import type { BitFilters } from "./bit-filters.ts";

export type ReactionItem = {
	id: string;
	counts: Record<Reaction, number>;
	mine: Reaction[];
};

export class ReactionError extends Error {
	readonly status: number;

	constructor(status: number) {
		super(`Bits reaction request failed (${status})`);
		this.status = status;
	}
}

const uuid =
	/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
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
		mine.every(
			(code) =>
				typeof code === "string" && isReaction(code) && counts[code] !== 0,
		)
	);
}

// Share the first-cookie exchange across cards and Swup visits. A read after
// navigation must see the preceding write, even if its old card is gone.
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
	path: string,
	method: "GET" | "PUT" | "DELETE",
	caller?: AbortSignal,
): Promise<unknown> {
	const timeout = AbortSignal.timeout(10_000);
	const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;
	// Capture earlier writes before setReaction queues this request. Waiting
	// and the optional cookie retry share the same deadline as the request.
	await waitForWrites(signal);
	const url = `/api/bits/${path}`;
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
	ids: string[],
	signal: AbortSignal,
): Promise<ReactionItem[]> {
	const unique = [...new Set(ids)];
	if (!unique.length) return [];
	if (unique.length > 50 || !unique.every((id) => uuid.test(id))) {
		throw new Error("Invalid Bits reaction IDs");
	}
	const data = await request(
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
		throw new Error("Invalid Bits reactions");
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
	const data = await request(`ranking?${params}`, "GET", signal);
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
			typeof item.id !== "string" ||
			!uuid.test(item.id) ||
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

export async function setReaction(id: string, emoji: Reaction, add: boolean) {
	if (!uuid.test(id) || !isReaction(emoji))
		throw new Error("Invalid Bits reaction");
	const update = request(`${id}/reactions/${emoji}`, add ? "PUT" : "DELETE");
	// A timeout in the queue must not let later requests skip earlier writes.
	// Only the initiating card needs to handle the individual error.
	writes = Promise.allSettled([writes, update]).then(() => undefined);
	const data = await update;
	if (!validItem(data, id) || data.mine.includes(emoji) !== add)
		throw new Error("Invalid Bits reaction update");
	return data;
}
