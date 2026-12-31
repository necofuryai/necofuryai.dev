import { z } from "astro/zod";

export const discussionRepository = "necofuryai/blog-comments";
export const discussionNumber = z.int32().positive();

export function discussionUrl(number: number) {
	return `https://github.com/${discussionRepository}/discussions/${discussionNumber.parse(number)}`;
}

// A discussion belongs to exactly one original, even across collections.
export function validateDiscussionNumbers(
	originals: { id: string; data: { discussionNumber?: number } }[],
) {
	const owners = new Map<number, string>();
	for (const { id, data } of originals) {
		const number = data.discussionNumber;
		if (number === undefined) continue;
		const owner = owners.get(number);
		if (owner !== undefined)
			throw new Error(`Discussion #${number} is shared by ${owner} and ${id}`);
		owners.set(number, id);
	}
}
