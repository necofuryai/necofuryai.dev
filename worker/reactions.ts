import { PAGE_SIZE } from "../src/constants/constants.ts";
import {
	REACTIONS,
	type Reaction,
	type ReactionCollection,
} from "../src/constants/reactions.ts";

type Group = { id: string; emoji: Reaction; count: number; mine: number };
const emojis = Object.keys(REACTIONS) as Reaction[];

// Keep existing Bit keys and visitor digests intact. A Post may share a
// public UUID with a Bit, so namespace it before hashing or accessing D1.
function storageId(collection: ReactionCollection, id: string) {
	return collection === "posts" ? `post:${id}` : id;
}

// The browser holds the only copy of the random cookie. The database cannot
// use its per-item identifier to link the visitor's reactions across items.
async function visitorId(id: string, cookie: string) {
	const input = new TextEncoder().encode(`${id}:${cookie}`);
	const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
	return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join(
		"",
	);
}

function groupQuery(db: D1Database, visitors: Record<string, string>) {
	// Start with the bounded list of requested IDs, then use the (bit_id,
	// emoji) index. No query per card and no visitor IDs in the result.
	return db
		.prepare(`
		SELECT r.bit_id AS id, r.emoji, count(*) AS count,
		       max(r.visitor_id = selected.value) AS mine
		FROM json_each(?1) AS selected
		CROSS JOIN reactions AS r ON r.bit_id = selected.key
		GROUP BY r.bit_id, r.emoji
	`)
		.bind(JSON.stringify(visitors));
}

function summarize(
	collection: ReactionCollection,
	ids: string[],
	groups: Group[],
) {
	const byId = new Map<string, Map<Reaction, Group>>();
	for (const row of groups) {
		if (!byId.has(row.id)) byId.set(row.id, new Map());
		byId.get(row.id)?.set(row.emoji, row);
	}
	return ids.map((id) => {
		const counts = byId.get(storageId(collection, id));
		return {
			id,
			counts: Object.fromEntries(
				emojis.map((key) => [key, counts?.get(key)?.count ?? 0]),
			),
			mine: emojis.filter((key) => counts?.get(key)?.mine),
		};
	});
}

export async function readReactions(
	db: D1Database,
	collection: ReactionCollection,
	ids: string[],
	cookie?: string,
) {
	const visitors = await Promise.all(
		ids.map(async (id) => {
			const key = storageId(collection, id);
			return [key, cookie ? await visitorId(key, cookie) : ""];
		}),
	);
	const rows = await groupQuery(db, Object.fromEntries(visitors)).all<Group>();
	return summarize(collection, ids, rows.results);
}

export async function changeReaction(
	db: D1Database,
	collection: ReactionCollection,
	id: string,
	emoji: Reaction,
	cookie: string,
	add: boolean,
) {
	const key = storageId(collection, id);
	const visitor = await visitorId(key, cookie);
	const statement = add
		? "INSERT INTO reactions (bit_id, visitor_id, emoji) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING"
		: "DELETE FROM reactions WHERE bit_id = ?1 AND visitor_id = ?2 AND emoji = ?3";
	// D1 commits the mutation and its response snapshot as one transaction.
	const [, rows] = await db.batch<Group>([
		db.prepare(statement).bind(key, visitor, emoji),
		groupQuery(db, { [key]: visitor }),
	]);
	return summarize(collection, [id], rows.results)[0];
}

export async function rankBits(
	db: D1Database,
	candidates: { id: string; published: number }[],
	page: number,
) {
	const total = candidates.length;
	const offset = (page - 1) * PAGE_SIZE;
	const items: { id: string; count: number }[] = [];
	if (offset < total) {
		// One bound parameter for all eligible IDs, including zero-count Bits.
		// Paginate only after the entire filtered set has been ranked.
		const dates = Object.fromEntries(
			candidates.map(({ id, published }) => [id, published]),
		);
		const result = await db
			.prepare(`
			SELECT b.key AS id, count(r.emoji) AS count
			FROM json_each(?1) AS b
			LEFT JOIN reactions AS r ON r.bit_id = b.key
			GROUP BY b.key
			ORDER BY count DESC, b.value DESC, b.key ASC
			LIMIT ?2 OFFSET ?3
		`)
			.bind(JSON.stringify(dates), PAGE_SIZE, offset)
			.all<{ id: string; count: number }>();
		items.push(...result.results);
	}
	return { items, total, page, pageSize: PAGE_SIZE };
}
