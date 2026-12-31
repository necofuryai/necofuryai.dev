import { z } from "astro/zod";
import { discussionNumber } from "../discussions.ts";

export const bitSchema = z.object({
	bitId: z.uuidv4().toLowerCase(),
	title: z.string().trim().min(1),
	published: z.date(),
	tags: z.array(z.string().trim().min(1)).default([]),
	draft: z.boolean().default(false),
	discussionNumber: discussionNumber.optional(),
	pinned: z.boolean().default(false),
	promotion: z.boolean().default(false),
	lang: z.enum(["ja", "en"]).optional(),
	slug: z.never().optional(),
});

// A single UUID may appear twice, but only for the same Japanese/English pair.
// Check the full collection, including drafts, before filtering for publication.
export function validateBitIds(
	entries: { id: string; data: Record<string, unknown> }[],
) {
	const owners = new Map<string, string>();
	const ids = new Map<string, string>();
	for (const { id, data } of entries) {
		const slug = id.replace(/^en\//, "");
		const bitId = String(data.bitId);
		const owner = owners.get(bitId);
		if (owner && owner.replace(/^en\//, "") !== slug) {
			throw new Error(`Duplicate bitId in bits/${owner}.md and bits/${id}.md`);
		}
		if (ids.has(slug) && ids.get(slug) !== bitId) {
			throw new Error(
				`bits/${slug}.md and bits/en/${slug}.md must share bitId`,
			);
		}
		if (data.lang && data.lang !== (id === slug ? "ja" : "en")) {
			throw new Error(`Incorrect lang in bits/${id}.md`);
		}
		owners.set(bitId, id);
		ids.set(slug, bitId);
	}
}
